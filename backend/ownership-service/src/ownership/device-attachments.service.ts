import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { DeviceAttachment } from './device-attachment.entity';
import { DeviceEvent } from './device-event.entity';
import { SYSTEM_EVENT_TYPES } from './enums/device-event.enum';
import { holder, TrackingDevicesService } from './tracking-devices.service';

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
  /** Whether this user may remove it. */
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
    userId: number,
    eventId: string | null,
    files: AttachmentFile[],
  ): Promise<AttachmentView[]> {
    const device = await this.devices.get(code, userId);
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
        event.authorUserId !== userId
      ) {
        throw new ForbiddenException('Only its author may change an event');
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
          uploadedByUserId: userId,
          authorOrganizationId: null,
        }),
      ),
    );
    return saved.map((a) => this.view(a, userId));
  }

  /** All of a device's, the latest first, each with its event. */
  async list(code: string, userId: number): Promise<AttachmentView[]> {
    const device = await this.devices.get(code, userId);
    const found = await this.attachments.find({
      where: { ownershipId: device.id },
      relations: { event: true },
      order: { createdAt: 'DESC', id: 'DESC' },
    });
    return found.map((a) => ({
      ...this.view(a, userId),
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
    userId: number,
  ): Promise<Record<string, AttachmentView[]>> {
    if (!eventIds.length) return {};
    const found = await this.attachments.find({
      where: { eventId: In(eventIds) },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
    const byEvent: Record<string, AttachmentView[]> = {};
    for (const a of found) {
      const id = a.eventId as string;
      byEvent[id] = [...(byEvent[id] ?? []), this.view(a, userId)];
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

  async file(id: string, userId: number): Promise<AttachmentFileRef> {
    const { storageKey, mimeType, originalName } = await this.held(id, userId);
    return { storageKey, mimeType, originalName };
  }

  /** Its row goes here; its file is the gateway's to delete, by its key. */
  async remove(id: string, userId: number): Promise<{ storageKey: string }> {
    const attachment = await this.held(id, userId);
    if (attachment.uploadedByUserId !== userId) {
      throw new ForbiddenException('Only who added an attachment may remove it');
    }
    await this.attachments.delete(attachment.id);
    return { storageKey: attachment.storageKey };
  }

  /** An attachment of a device this user holds. */
  private async held(id: string, userId: number): Promise<DeviceAttachment> {
    const attachment = await this.attachments.findOne({
      where: {
        id,
        ownership: { userId: holder(userId), archivedAt: IsNull() },
      },
    });
    if (!attachment) throw new NotFoundException(`Attachment ${id} not found`);
    return attachment;
  }

  private view(a: DeviceAttachment, userId: number): AttachmentView {
    return {
      id: a.id,
      eventId: a.eventId ?? null,
      kind: a.kind,
      mimeType: a.mimeType,
      originalName: a.originalName,
      sizeBytes: a.sizeBytes,
      createdAt: a.createdAt,
      deletable: a.uploadedByUserId === userId,
    };
  }
}
