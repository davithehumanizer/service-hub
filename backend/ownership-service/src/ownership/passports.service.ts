import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Not, Repository } from 'typeorm';
import { Ownership } from './ownership.entity';
import { DeviceEvent } from './device-event.entity';
import { DeviceEventPart } from './device-event-part.entity';
import { DeviceAttachment } from './device-attachment.entity';
import {
  DeviceEventSource,
  DeviceEventType,
} from './enums/device-event.enum';
import { normalizeCode } from './device-code';
import { DeviceEventsService } from './device-events.service';

/** The one answer for an unknown code, a private passport and an archived device. */
export const PASSPORT_NOT_FOUND = 'PASSPORT_NOT_FOUND';

/** The latest entries a public passport shows. */
export const PASSPORT_ENTRIES = 100;

export interface PassportEntry {
  type: string;
  occurredAt: string;
  description: string | null;
  /** A status change's two ends. */
  status: { from: string | null; to: string | null } | null;
  /** What a repair journey said: its issues, or its outcome (§6.15). */
  journey: {
    issues: string[];
    outcome: string | null;
    solutionTag: string | null;
  } | null;
  parts: { name: string; condition: string | null }[];
  source: string;
  /** The organization that verified it, for the gateway to name. */
  verifiedBy: string | null;
  /** Its photos' ids. */
  photos: string[];
}

export interface PassportView {
  code: string;
  modelId: number | null;
  status: string;
  visualCondition: string;
  acquiredYear: number | null;
  interventions: number;
  partsReplaced: number;
  entries: PassportEntry[];
}

const text = (value: unknown): string | null =>
  typeof value === 'string' ? value : null;

const texts = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];

/**
 * A device's public passport (docs/device-tracking.md §6.14), read without an
 * account once its holder has made it public. Every field is listed here, so
 * one added to the device later stays private until it is added here too:
 * never a cost, a note, a duration, a PDF, a serial number, a nickname nor a
 * person.
 */
@Injectable()
export class PassportsService {
  constructor(
    @InjectRepository(Ownership)
    private readonly ownerships: Repository<Ownership>,
    @InjectRepository(DeviceEvent)
    private readonly events: Repository<DeviceEvent>,
    @InjectRepository(DeviceEventPart)
    private readonly parts: Repository<DeviceEventPart>,
    @InjectRepository(DeviceAttachment)
    private readonly attachments: Repository<DeviceAttachment>,
    private readonly history: DeviceEventsService,
  ) {}

  async get(code: string): Promise<PassportView> {
    const device = await this.published(code);
    const [found, figures] = await Promise.all([
      this.events.find({
        where: { ownershipId: device.id },
        order: { occurredAt: 'DESC', createdAt: 'DESC', id: 'DESC' },
        take: PASSPORT_ENTRIES,
      }),
      this.history.indicators(device),
    ]);
    const ids = found.map((e) => e.id);
    const [parts, photos] = ids.length
      ? await Promise.all([
          this.parts.find({ where: { eventId: In(ids) } }),
          this.attachments.find({
            where: { eventId: In(ids), kind: 'photo' },
            select: { id: true, eventId: true },
            order: { createdAt: 'ASC', id: 'ASC' },
          }),
        ])
      : [[], []];
    return {
      code: device.code,
      modelId: device.modelId,
      status: device.status,
      visualCondition: device.visualCondition,
      acquiredYear: device.acquiredAt
        ? new Date(device.acquiredAt).getUTCFullYear()
        : null,
      interventions: figures.interventions,
      partsReplaced: figures.partsReplaced,
      entries: found.map((e) => ({
        type: e.type,
        occurredAt: String(e.occurredAt).slice(0, 10),
        description: e.description ?? null,
        status:
          e.type === DeviceEventType.StatusChanged && e.data
            ? { from: text(e.data.from), to: text(e.data.to) }
            : null,
        journey: e.journeyId
          ? {
              issues: texts(e.data?.issues),
              outcome: text(e.data?.outcome),
              solutionTag: text(e.data?.solutionTag),
            }
          : null,
        parts: parts
          .filter((p) => p.eventId === e.id)
          .map((p) => ({ name: p.name, condition: p.condition ?? null })),
        source: e.source,
        verifiedBy:
          e.source === DeviceEventSource.Verified
            ? (e.authorOrganizationId ?? null)
            : null,
        photos: photos.filter((a) => a.eventId === e.id).map((a) => a.id),
      })),
    };
  }

  /** A photo of one of its entries: never a PDF, nor the device's own. */
  async photo(
    code: string,
    id: string,
  ): Promise<{ storageKey: string; mimeType: string }> {
    const device = await this.published(code);
    const found = await this.attachments.findOne({
      where: { id, ownershipId: device.id, kind: 'photo', eventId: Not(IsNull()) },
    });
    if (!found) throw new NotFoundException(PASSPORT_NOT_FOUND);
    return { storageKey: found.storageKey, mimeType: found.mimeType };
  }

  private async published(code: string): Promise<Ownership> {
    const stored = normalizeCode(code);
    const device = stored
      ? await this.ownerships.findOne({
          where: { code: stored, passportPublic: true, archivedAt: IsNull() },
        })
      : null;
    if (!device) throw new NotFoundException(PASSPORT_NOT_FOUND);
    return device;
  }
}
