import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, Repository, SelectQueryBuilder } from 'typeorm';
import { Ownership } from './ownership.entity';
import { normalizeCode, saveWithNewCode } from './device-code';
import { DeviceStatus, INACTIVE_STATUSES } from './enums/device-status.enum';
import { Actor, heldBy, holderOf, Space } from './actor';
import { DeviceTransfer, TransferStatus } from './device-transfer.entity';

/** What a holder may set on a tracked device. */
export interface TrackedDeviceChanges {
  modelId?: number;
  deviceId?: number | null;
  nickname?: string | null;
  serialNumber?: string | null;
  visualCondition?: string;
  usageIntensity?: string;
  acquiredAt?: Date | null;
  passportPublic?: boolean;
}

export interface TrackedDeviceQuery {
  actor: Actor;
  space?: Space;
  q?: string;
  /** The models of the space whose brand or name match `q`, found by the gateway. */
  qModelIds?: number[];
  /** The models of the space of the brand filtered on. */
  modelIds?: number[];
  status?: string;
  active?: boolean;
  page?: number;
  limit?: number;
}

export interface TrackedDevicePage {
  items: Ownership[];
  total: number;
  /** The device whose code `q` is, typed any way: the page opens it. */
  exactCode: string | null;
}

const like = (q: string) => `%${q.replace(/[\\%_]/g, '\\$&')}%`;

/**
 * The device tracking module's devices (docs/device-tracking.md §6): a
 * person's own, or their organization's, designated by their code. Every
 * query is scoped to what the actor holds; an archived device is gone, and
 * someone else's is not found, whether it exists or not.
 */
@Injectable()
export class TrackingDevicesService {
  constructor(
    @InjectRepository(Ownership)
    private readonly ownerships: Repository<Ownership>,
  ) {}

  /** In the actor's own space, or in their organization's, with its prefix. */
  register(
    actor: Actor,
    device: TrackedDeviceChanges & { modelId: number },
    space: Space = 'personal',
  ): Promise<Ownership> {
    const holder = holderOf(actor, space);
    const organization = holder.organizationId !== null;
    return saveWithNewCode(
      this.ownerships,
      {
        ...holder,
        registeredByUserId: actor.userId,
        modelId: device.modelId,
        deviceId: device.deviceId ?? null,
        nickname: device.nickname ?? null,
        serialNumber: device.serialNumber ?? null,
        visualCondition: device.visualCondition,
        usageIntensity: device.usageIntensity,
        acquiredAt: device.acquiredAt ?? null,
        status: organization ? DeviceStatus.Received : DeviceStatus.InUse,
        statusChangedAt: new Date(),
      },
      organization ? (actor.organizationCode ?? undefined) : undefined,
    );
  }

  async list(query: TrackedDeviceQuery): Promise<TrackedDevicePage> {
    const { q, qModelIds, modelIds, status, active } = query;
    const holder = holderOf(query.actor, query.space);
    const limit = query.limit ?? 25;
    const page = query.page ?? 1;
    const exactCode = q ? normalizeCode(q) : null;
    // Wherever it is held, as long as the actor reaches it.
    const exact = exactCode
      ? await this.ownerships.findOne({
          where: heldBy(query.actor).map((held) => ({ ...held, code: exactCode })),
        })
      : null;
    // A brand of which the space has no device: nothing to list.
    if (modelIds && modelIds.length === 0) {
      return { items: [], total: 0, exactCode: exact?.code ?? null };
    }

    const found = this.inSpace(this.ownerships.createQueryBuilder('o'), holder);
    if (status) found.andWhere('o.status = :status', { status });
    if (active !== undefined) {
      found.andWhere(
        active
          ? 'o.status NOT IN (:...inactive)'
          : 'o.status IN (:...inactive)',
        { inactive: INACTIVE_STATUSES },
      );
    }
    if (modelIds) found.andWhere('o.modelId IN (:...modelIds)', { modelIds });
    if (q) {
      found.andWhere(
        new Brackets((match) => {
          match
            .where('o.code ILIKE :like')
            .orWhere('o.nickname ILIKE :like')
            .orWhere('o.serialNumber ILIKE :like');
          if (qModelIds?.length) {
            match.orWhere('o.modelId IN (:...qModelIds)', { qModelIds });
          }
        }),
        { like: like(q) },
      );
    }
    const [items, total] = await found
      .orderBy('o.createdAt', 'DESC')
      .addOrderBy('o.id', 'ASC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();
    return { items, total, exactCode: exact?.code ?? null };
  }

  /** The models of a space's devices, for the gateway to match `q` or a brand. */
  async modelIds(actor: Actor, space?: Space): Promise<number[]> {
    const holder = holderOf(actor, space);
    const rows: { modelId: number }[] = await this.inSpace(
      this.ownerships
        .createQueryBuilder('o')
        .select('DISTINCT o.modelId', 'modelId'),
      holder,
    )
      .andWhere('o.modelId IS NOT NULL')
      .getRawMany();
    return rows.map((r) => Number(r.modelId));
  }

  async get(code: string, actor: Actor): Promise<Ownership> {
    const stored = normalizeCode(code);
    const device = stored
      ? await this.ownerships.findOne({
          where: heldBy(actor).map((held) => ({ ...held, code: stored })),
        })
      : null;
    if (!device) throw new NotFoundException(`Device ${code} not found`);
    return device;
  }

  async update(
    code: string,
    actor: Actor,
    changes: TrackedDeviceChanges,
  ): Promise<Ownership> {
    const device = await this.get(code, actor);
    const defined = Object.entries(changes).filter(([, v]) => v !== undefined);
    Object.assign(device, Object.fromEntries(defined));
    return this.ownerships.save(device);
  }

  /** An offer of it still pending is withdrawn. */
  async archive(code: string, actor: Actor): Promise<{ success: true }> {
    const device = await this.get(code, actor);
    device.archivedAt = new Date();
    await this.ownerships.manager.transaction(async (manager) => {
      await manager.save(device);
      await manager.update(
        DeviceTransfer,
        { ownershipId: device.id, status: TransferStatus.Pending },
        { status: TransferStatus.Cancelled, resolvedAt: new Date() },
      );
    });
    return { success: true };
  }

  /** The devices of one space, still there. */
  private inSpace(
    found: SelectQueryBuilder<Ownership>,
    holder: ReturnType<typeof holderOf>,
  ): SelectQueryBuilder<Ownership> {
    return (
      holder.organizationId !== null
        ? found.where('o.organizationId = :organizationId', {
            organizationId: holder.organizationId,
          })
        : found.where('o.userId = :userId', { userId: holder.userId })
    ).andWhere('o.archivedAt IS NULL');
  }
}
