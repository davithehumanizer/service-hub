import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { DeviceAttachment } from './device-attachment.entity';
import { DeviceEvent } from './device-event.entity';
import { Ownership } from './ownership.entity';
import { SYSTEM_EVENT_TYPES } from './enums/device-event.enum';
import { TrackingDevicesService } from './tracking-devices.service';
import { Actor, heldBy, mayChange, ofHoldingSpace } from './actor';

/** Ten per event (docs/device-tracking.md §2). */
export const MAX_ATTACHMENTS_PER_EVENT = 10;

const KIND_BY_MIME: Record<string, 'photo' | 'document'> = {
  'image/jpeg': 'photo',
  'image/png': 'photo',
  'image/webp': 'photo',
  'application/pdf': 'document',
};

/** A file the gateway has stored, to record. */
export interface AttachmentFile {
  storageKey: string;
  mimeType: string;
  originalName: string;
  sizeBytes: number;
}

export interface AttachmentView {
  id: string;
  eventId: string | null;
  kind: string;
  mimeType: string;
  originalName: string;
  sizeBytes: number;
  createdAt: Date;
  /** Whether this actor may remove it. */
  deletable: boolean;
  /** Its event, in the device's list of attachments. */
  event?: Pick<DeviceEvent, 'type' | 'occurredAt' | 'description'> | null;
}

/** What the gateway needs to serve a file. */
export interface AttachmentFileRef {
  storageKey: string;
  mimeType: string;
  originalName: string;
}

/** Who added an attachment, as an event's author. */
const authorship = (a: DeviceAttachment) => ({
  authorUserId: a.uploadedByUserId,
  authorOrganizationId: a.authorOrganizationId,
});

/** Photos pass on with the device; a PDF stays with the space that added it (§5). */
const shown = (a: DeviceAttachment, device: Pick<Ownership, 'userId' | 'organizationId'>) =>
  a.kind !== 'document' || ofHoldingSpace(device, authorship(a));

/**
 * The photos and PDFs of a device and of its events. Every call goes through
 * the device's holder, as for its events.
 */
@Injectable()
export class DeviceAttachmentsService {
  constructor(
    @InjectRepository(DeviceAttachment)
    private readonly attachments: Repository<DeviceAttachment>,
    @InjectRepository(DeviceEvent)
    private readonly events: Repository<DeviceEvent>,
    private readonly devices: TrackingDevicesService,
  ) {}

  async add(
    code: string,
    actor: Actor,
    eventId: string | null,
    files: AttachmentFile[],
  ): Promise<AttachmentView[]> {
    const device = await this.devices.get(code, actor);
    if (!files.length) throw new BadRequestException('No file to attach');
    for (const file of files) {
      if (!KIND_BY_MIME[file.mimeType]) {
        throw new BadRequestException(`Not an attachment type: ${file.mimeType}`);
      }
    }
    if (eventId) {
      const event = await this.events.findOne({
        where: { id: eventId, ownershipId: device.id },
      });
      if (!event) throw new NotFoundException(`Event ${eventId} not found`);
      if (
        SYSTEM_EVENT_TYPES.includes(event.type) ||
        !mayChange(actor, device, event)
      ) {
        throw new ForbiddenException(
          'Only its author, or a manager of the organization, may change an event',
        );
      }
      const already = await this.attachments.count({ where: { eventId } });
      if (already + files.length > MAX_ATTACHMENTS_PER_EVENT) {
        throw new BadRequestException(
          `An event has ${MAX_ATTACHMENTS_PER_EVENT} attachments at most`,
        );
      }
    }
    const saved = await this.attachments.save(
      files.map((file) =>
        this.attachments.create({
          ownershipId: device.id,
          eventId,
          storageKey: file.storageKey,
          mimeType: file.mimeType,
          kind: KIND_BY_MIME[file.mimeType],
          originalName: file.originalName.slice(0, 255),
          sizeBytes: file.sizeBytes,
          uploadedByUserId: actor.userId,
          authorOrganizationId: device.organizationId ?? null,
        }),
      ),
    );
    return saved.map((a) => this.view(a, actor, device));
  }

  /** All of a device's, the latest first, each with its event. */
  async list(code: string, actor: Actor): Promise<AttachmentView[]> {
    const device = await this.devices.get(code, actor);
    const found = await this.attachments.find({
      where: { ownershipId: device.id },
      relations: { event: true },
      order: { createdAt: 'DESC', id: 'DESC' },
    });
    return found.filter((a) => shown(a, device)).map((a) => ({
      ...this.view(a, actor, device),
      event: a.event
        ? {
            type: a.event.type,
            occurredAt: a.event.occurredAt,
            description: a.event.description,
          }
        : null,
    }));
  }

  /** The timeline's: by event, in the order they were added. */
  async ofEvents(
    eventIds: string[],
    actor: Actor,
  ): Promise<Record<string, AttachmentView[]>> {
    if (!eventIds.length) return {};
    const found = await this.attachments.find({
      where: { eventId: In(eventIds) },
      relations: { ownership: true },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
    const byEvent: Record<string, AttachmentView[]> = {};
    for (const a of found) {
      if (!shown(a, a.ownership as Ownership)) continue;
      const id = a.eventId as string;
      const view = this.view(a, actor, a.ownership as Ownership);
      byEvent[id] = [...(byEvent[id] ?? []), view];
    }
    return byEvent;
  }

  /** The keys of an event's files, read before it goes with them. */
  async keysOfEvent(eventId: string): Promise<string[]> {
    const found = await this.attachments.find({
      where: { eventId },
      select: { id: true, storageKey: true },
    });
    return found.map((a) => a.storageKey);
  }

  async file(id: string, actor: Actor): Promise<AttachmentFileRef> {
    const attachment = await this.held(id, actor);
    if (!shown(attachment, attachment.ownership as Ownership)) {
      throw new NotFoundException(`Attachment ${id} not found`);
    }
    const { storageKey, mimeType, originalName } = attachment;
    return { storageKey, mimeType, originalName };
  }

  /** Its row goes here; its file is the gateway's to delete, by its key. */
  async remove(id: string, actor: Actor): Promise<{ storageKey: string }> {
    const attachment = await this.held(id, actor);
    if (!mayChange(actor, attachment.ownership as Ownership, authorship(attachment))) {
      throw new ForbiddenException(
        'Only who added an attachment, or a manager of the organization, may remove it',
      );
    }
    await this.attachments.delete(attachment.id);
    return { storageKey: attachment.storageKey };
  }

  /** An attachment of a device this actor reaches. */
  private async held(id: string, actor: Actor): Promise<DeviceAttachment> {
    const attachment = await this.attachments.findOne({
      where: heldBy(actor).map((held) => ({ id, ownership: held })),
      relations: { ownership: true },
    });
    if (!attachment) throw new NotFoundException(`Attachment ${id} not found`);
    return attachment;
  }

  private view(
    a: DeviceAttachment,
    actor: Actor,
    device: Pick<Ownership, 'organizationId'>,
  ): AttachmentView {
    return {
      id: a.id,
      eventId: a.eventId ?? null,
      kind: a.kind,
      mimeType: a.mimeType,
      originalName: a.originalName,
      sizeBytes: a.sizeBytes,
      createdAt: a.createdAt,
      deletable: mayChange(actor, device, authorship(a)),
    };
  }
}
