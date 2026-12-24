import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, IsNull, MoreThan, Repository } from 'typeorm';
import { createHash, randomBytes } from 'crypto';
import { Ownership } from './ownership.entity';
import { DeviceEvent } from './device-event.entity';
import { DeviceTransfer, TransferStatus } from './device-transfer.entity';
import { DeviceEventSource, DeviceEventType } from './enums/device-event.enum';
import { DeviceStatus } from './enums/device-status.enum';
import { TrackingDevicesService } from './tracking-devices.service';
import { DeviceEventsService, EventView } from './device-events.service';
import { Actor, heldBy, holderOf, Space } from './actor';
import { today } from './day';

const TRANSFER_DAYS = 14;
const DAY = 24 * 60 * 60 * 1000;

const hashOf = (token: string) =>
  createHash('sha256').update(token).digest('hex');
const normalEmail = (email: string | null | undefined) =>
  (email ?? '').trim().toLowerCase();
const expiry = () => new Date(Date.now() + TRANSFER_DAYS * DAY);
const isExpired = (t: Pick<DeviceTransfer, 'expiresAt'>) =>
  new Date(t.expiresAt).getTime() < Date.now();

/** A holder, as a transfer entry records it. */
type Holder = { userId: number } | { organizationId: string };
const holderData = (o: Pick<Ownership, 'userId' | 'organizationId'>): Holder =>
  o.organizationId
    ? { organizationId: o.organizationId }
    : { userId: o.userId as number };

/** The e-mailed link's token, or, signed in with the invited address, the id. */
export type TransferRef = { token?: string; id?: string };

export interface TransferView {
  id: string;
  code: string;
  modelId: number | null;
  deviceId: number | null;
  /** The sender's name for the device: never shown to the recipient. */
  nickname: string | null;
  /** Null once that account is deleted. */
  toEmail: string | null;
  status: string;
  expiresAt: Date;
  expired: boolean;
  createdAt: Date;
  from: { userId: number | null; organizationId: string | null };
}

export interface TransferPreview {
  forThisAccount: boolean;
  transfer: Omit<TransferView, 'nickname'>;
  /** Only for the account invited, and while the device is still there. */
  device: {
    visualCondition: string;
    status: string;
    interventions: number;
    partsReplaced: number;
    latest: Pick<EventView, 'type' | 'occurredAt' | 'description'>[];
  } | null;
}

/** The token goes out by e-mail; only its hash stays here. */
export interface Issued {
  transfer: TransferView;
  token: string;
}

/**
 * A device passed from one holder to another (docs/device-tracking.md §6.9):
 * its holder offers it to an e-mail address, and the account with that
 * address accepts it into one of its spaces, or declines it. Accepting moves
 * the device, its status and an entry of its history in one transaction.
 */
@Injectable()
export class DeviceTransfersService {
  constructor(
    @InjectRepository(DeviceTransfer)
    private readonly transfers: Repository<DeviceTransfer>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly devices: TrackingDevicesService,
    private readonly events: DeviceEventsService,
  ) {}

  /** One pending transfer per device; an expired one gives way. */
  async create(code: string, actor: Actor, toEmail: string): Promise<Issued> {
    const device = await this.devices.get(code, actor);
    const email = normalEmail(toEmail);
    if (!email) throw new BadRequestException('An e-mail address is needed');
    const pending = await this.transfers.findOne({
      where: { ownershipId: device.id, status: TransferStatus.Pending },
    });
    if (pending && !isExpired(pending)) {
      throw new ConflictException('TRANSFER_PENDING');
    }
    return this.dataSource.transaction(async (manager) => {
      if (pending) {
        await manager.update(DeviceTransfer, pending.id, {
          status: TransferStatus.Cancelled,
          resolvedAt: new Date(),
        });
      }
      const token = randomBytes(32).toString('base64url');
      const saved = await manager.save(
        manager.create(DeviceTransfer, {
          ownershipId: device.id,
          fromUserId: device.userId,
          fromOrganizationId: device.organizationId,
          toEmail: email,
          tokenHash: hashOf(token),
          status: TransferStatus.Pending,
          expiresAt: expiry(),
          createdByUserId: actor.userId,
        }),
      );
      return { transfer: this.view(saved, device), token };
    });
  }

  /** A new link, valid 14 days again; the former one stops working. */
  async renew(id: string, actor: Actor): Promise<Issued> {
    const transfer = await this.sent(id, actor);
    const token = randomBytes(32).toString('base64url');
    await this.transfers.update(transfer.id, {
      tokenHash: hashOf(token),
      expiresAt: expiry(),
    });
    const renewed = { ...transfer, expiresAt: expiry() };
    return { transfer: this.view(renewed, transfer.ownership as Ownership), token };
  }

  async cancel(id: string, actor: Actor): Promise<{ success: true }> {
    const transfer = await this.sent(id, actor);
    await this.transfers.update(transfer.id, {
      status: TransferStatus.Cancelled,
      resolvedAt: new Date(),
    });
    return { success: true };
  }

  /** The offer of a device still pending, for its page. */
  async pendingOf(
    ownershipId: string,
  ): Promise<Pick<TransferView, 'id' | 'toEmail' | 'expiresAt' | 'expired'> | null> {
    const found = await this.transfers.findOne({
      where: { ownershipId, status: TransferStatus.Pending },
    });
    return found
      ? {
          id: found.id,
          toEmail: found.toEmail,
          expiresAt: found.expiresAt,
          expired: isExpired(found),
        }
      : null;
  }

  /** A space's devices on offer, expired offers included: their sender renews or cancels them. */
  async outgoing(actor: Actor, space?: Space): Promise<TransferView[]> {
    const holder = holderOf(actor, space);
    const found = await this.transfers.find({
      where: {
        status: TransferStatus.Pending,
        ownership:
          holder.organizationId !== null
            ? { organizationId: holder.organizationId, archivedAt: IsNull() }
            : { userId: holder.userId as number, archivedAt: IsNull() },
      },
      relations: { ownership: true },
      order: { createdAt: 'DESC' },
    });
    return found.map((t) => this.view(t, t.ownership as Ownership));
  }

  /** What is offered to this address, and still valid. */
  async incoming(email: string): Promise<TransferView[]> {
    const address = normalEmail(email);
    if (!address) return [];
    const found = await this.transfers.find({
      where: {
        toEmail: address,
        status: TransferStatus.Pending,
        expiresAt: MoreThan(new Date()),
        ownership: { archivedAt: IsNull() },
      },
      relations: { ownership: true },
      order: { createdAt: 'DESC' },
    });
    return found.map((t) => ({
      ...this.view(t, t.ownership as Ownership),
      nickname: null,
    }));
  }

  /**
   * What the recipient sees before answering. Someone else holding the link
   * sees the offer, not the device's history.
   */
  async lookup(ref: TransferRef, email: string): Promise<TransferPreview> {
    const transfer = await this.byRef(this.transfers.manager, ref, email);
    const device = transfer.ownership as Ownership;
    const forThisAccount = transfer.toEmail === normalEmail(email);
    const { nickname: _nickname, ...view } = this.view(transfer, device);
    if (!forThisAccount || device.archivedAt) {
      return { forThisAccount, transfer: view, device: null };
    }
    const [indicators, latest] = await Promise.all([
      this.events.indicators(device),
      this.events.preview(device),
    ]);
    return {
      forThisAccount,
      transfer: view,
      device: {
        visualCondition: device.visualCondition,
        status: device.status,
        interventions: indicators.interventions,
        partsReplaced: indicators.partsReplaced,
        latest,
      },
    };
  }

  /**
   * Into one of the recipient's spaces: the device changes holder, restarts
   * from that space's default status, closes its passport, and its history
   * records the transfer.
   */
  async accept(
    ref: TransferRef,
    actor: Actor,
    email: string,
    space: Space = 'personal',
  ): Promise<{ code: string; space: Space }> {
    const target = holderOf(actor, space);
    return this.dataSource.transaction(async (manager) => {
      const transfer = await this.usable(manager, ref, email);
      const device = transfer.ownership as Ownership;
      if (
        (target.organizationId ?? null) === (device.organizationId ?? null) &&
        (target.userId ?? null) === (device.userId ?? null)
      ) {
        throw new BadRequestException('ALREADY_HOLDER');
      }
      const status = target.organizationId
        ? DeviceStatus.Received
        : DeviceStatus.InUse;
      await manager.update(Ownership, device.id, {
        userId: target.userId,
        organizationId: target.organizationId,
        status,
        statusChangedAt: new Date(),
        passportPublic: false,
        // The former holder's name for it, never shown to the recipient.
        nickname: null,
      });
      await manager.insert(DeviceEvent, {
        ownershipId: device.id,
        type: DeviceEventType.Transferred,
        occurredAt: today(),
        data: {
          from: holderData(device),
          to: holderData(target),
          status: { from: device.status, to: status },
        },
        source: DeviceEventSource.System,
        authorUserId: actor.userId,
        authorOrganizationId: target.organizationId,
      });
      await manager.update(DeviceTransfer, transfer.id, {
        status: TransferStatus.Accepted,
        acceptedByUserId: actor.userId,
        acceptedIntoOrganizationId: target.organizationId,
        resolvedAt: new Date(),
      });
      return { code: device.code, space };
    });
  }

  async decline(
    ref: TransferRef,
    email: string,
  ): Promise<{ success: true }> {
    await this.dataSource.transaction(async (manager) => {
      const transfer = await this.usable(manager, ref, email);
      await manager.update(DeviceTransfer, transfer.id, {
        status: TransferStatus.Declined,
        resolvedAt: new Date(),
      });
    });
    return { success: true };
  }

  /** A pending transfer of a device this actor holds. */
  private async sent(id: string, actor: Actor): Promise<DeviceTransfer> {
    const transfer = await this.transfers.findOne({
      where: heldBy(actor).map((held) => ({
        id,
        status: TransferStatus.Pending,
        ownership: held,
      })),
      relations: { ownership: true },
    });
    if (!transfer) throw new NotFoundException(`Transfer ${id} not found`);
    return transfer;
  }

  /** Pending, valid, for this account, of a device still there: locked until the answer is saved. */
  private async usable(
    manager: EntityManager,
    ref: TransferRef,
    email: string,
  ): Promise<DeviceTransfer> {
    const found = await this.byRef(manager, ref, email, true);
    if (found.toEmail !== normalEmail(email)) {
      throw new ForbiddenException('TRANSFER_FOR_ANOTHER_EMAIL');
    }
    if (found.status !== TransferStatus.Pending) {
      throw new GoneException('TRANSFER_CLOSED');
    }
    if (isExpired(found) || (found.ownership as Ownership).archivedAt) {
      throw new GoneException('TRANSFER_EXPIRED');
    }
    return found;
  }

  /** By token, whoever asks; by id, only for the address it was sent to. */
  private async byRef(
    manager: EntityManager,
    ref: TransferRef,
    email: string,
    lock = false,
  ): Promise<DeviceTransfer> {
    const where = ref.token
      ? { tokenHash: hashOf(ref.token) }
      : ref.id
        ? { id: ref.id, toEmail: normalEmail(email) || '-' }
        : null;
    // Locked alone: Postgres refuses FOR UPDATE on an outer join.
    const transfer = where
      ? await manager.findOne(DeviceTransfer, {
          where,
          ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}),
        })
      : null;
    if (!transfer) throw new NotFoundException('Transfer not found');
    transfer.ownership =
      (await manager.findOne(Ownership, { where: { id: transfer.ownershipId } })) ??
      undefined;
    if (!transfer.ownership) throw new NotFoundException('Transfer not found');
    return transfer;
  }

  private view(
    t: DeviceTransfer,
    device: Pick<Ownership, 'code' | 'modelId' | 'deviceId' | 'nickname'>,
  ): TransferView {
    return {
      id: t.id,
      code: device.code,
      modelId: device.modelId,
      deviceId: device.deviceId,
      nickname: device.nickname,
      toEmail: t.toEmail,
      status: t.status,
      expiresAt: t.expiresAt,
      expired: isExpired(t),
      createdAt: t.createdAt,
      from: { userId: t.fromUserId, organizationId: t.fromOrganizationId },
    };
  }
}
