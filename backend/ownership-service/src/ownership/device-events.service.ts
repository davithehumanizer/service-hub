import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, IsNull, Repository } from 'typeorm';
import { Ownership } from './ownership.entity';
import { DeviceEvent } from './device-event.entity';
import { DeviceEventPart } from './device-event-part.entity';
import {
  DeviceEventSource,
  DeviceEventType,
  INTERVENTION_TYPES,
  SYSTEM_EVENT_TYPES,
} from './enums/device-event.enum';
import { DeviceStatus } from './enums/device-status.enum';
import { TrackingDevicesService } from './tracking-devices.service';
import { isFuture, today } from './day';
import { Actor, heldBy, mayChange, ofHoldingSpace } from './actor';

export interface PartInput {
  name: string;
  partNumber?: string | null;
  condition?: string | null;
}

/** What a holder enters of an intervention. */
export interface EventInput {
  type?: string;
  occurredAt?: string;
  description?: string | null;
  notes?: string | null;
  cost?: number | null;
  durationMinutes?: number | null;
  /** Replace the event's parts when given. */
  parts?: PartInput[];
}

export interface EventView {
  id: string;
  type: string;
  occurredAt: string;
  description: string | null;
  notes: string | null;
  cost: number | null;
  durationMinutes: number | null;
  data: Record<string, unknown> | null;
  source: string;
  /** The repair journey that wrote it, for the space that has it. */
  journeyId: string | null;
  parts: PartInput[];
  createdAt: Date;
  /** Changed after it was entered. */
  edited: boolean;
  /** Whether this actor may change or delete it. */
  editable: boolean;
}

export interface TimelineQuery {
  type?: string;
  source?: string;
  offset?: number;
  limit?: number;
}

export interface Indicators {
  interventions: number;
  lastIntervention: Pick<EventView, 'type' | 'occurredAt' | 'description'> | null;
  partsReplaced: number;
  /** What the holding space entered: another space's never counts. */
  minutesSpent: number;
  totalCost: number;
}

export interface InterventionSummary {
  interventions: number;
  lastInterventionAt: string | null;
}

/** What a repair journey brings to its device's history (§6.15). */
export interface JourneyRecord {
  id: string;
  journeyDate: string | Date;
  issues?: string[] | null;
  problem?: string | null;
  /** Its answer, once given. */
  outcome?: string | null;
  declaredAt?: string | Date | null;
  solutionTag?: string | null;
  repairSolution?: string | null;
}

/** When a journey is tied to its device, or answered. */
export type JourneyStep = 'linked' | 'declared';

/** The answers that are a repair. */
const REPAIRED = ['Fixed', 'PartiallyFixed'];

/**
 * A device's history (docs/device-tracking.md §6.4 to §6.6): its holder, a
 * person or an organization's members, adds interventions and changes its
 * status; the system records the rest. Every call goes through the device,
 * so another holder's events are not found either.
 */
@Injectable()
export class DeviceEventsService {
  constructor(
    @InjectRepository(DeviceEvent)
    private readonly events: Repository<DeviceEvent>,
    @InjectRepository(DeviceEventPart)
    private readonly parts: Repository<DeviceEventPart>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly devices: TrackingDevicesService,
  ) {}

  async add(
    code: string,
    actor: Actor,
    input: EventInput & { type: string; occurredAt: string; status?: string },
  ): Promise<EventView> {
    const device = await this.devices.get(code, actor);
    const { status, ...entered } = input;
    this.check(entered);
    if (status !== undefined) this.checkStatus(status);
    const saved = await this.dataSource.transaction(async (manager) => {
      const event = await manager.save(
        manager.create(DeviceEvent, {
          ...this.fields(entered),
          ownershipId: device.id,
          type: entered.type,
          occurredAt: entered.occurredAt,
          // A person vouches for their own device; an organization's
          // entries are verified.
          source: device.organizationId
            ? DeviceEventSource.Verified
            : DeviceEventSource.UserReported,
          authorUserId: actor.userId,
          authorOrganizationId: device.organizationId ?? null,
          parts: (entered.parts ?? []).map((part) =>
            manager.create(DeviceEventPart, this.part(part)),
          ),
        }),
      );
      if (status && status !== device.status) {
        await this.recordStatus(manager, device, status, actor);
      }
      return event;
    });
    return this.view(saved, actor, device);
  }

  async changeStatus(
    code: string,
    actor: Actor,
    status: string,
  ): Promise<Ownership> {
    const device = await this.devices.get(code, actor);
    this.checkStatus(status);
    if (status === device.status) return device;
    await this.dataSource.transaction((manager) =>
      this.recordStatus(manager, device, status, actor),
    );
    return this.devices.get(code, actor);
  }

  async timeline(
    code: string,
    actor: Actor,
    query: TimelineQuery = {},
  ): Promise<{ items: EventView[]; nextOffset: number | null }> {
    const device = await this.devices.get(code, actor);
    const offset = query.offset ?? 0;
    const limit = query.limit ?? 20;
    const found = this.events
      .createQueryBuilder('e')
      .where('e.ownershipId = :id', { id: device.id });
    if (query.type) found.andWhere('e.type = :type', { type: query.type });
    if (query.source) {
      found.andWhere('e.source = :source', { source: query.source });
    }
    // An event entered after the fact finds its place by its date.
    const page = await found
      .orderBy('e.occurredAt', 'DESC')
      .addOrderBy('e.createdAt', 'DESC')
      .addOrderBy('e.id', 'DESC')
      .skip(offset)
      .take(limit + 1)
      .getMany();
    const items = page.slice(0, limit);
    const parts = items.length
      ? await this.parts.find({ where: { eventId: In(items.map((e) => e.id)) } })
      : [];
    return {
      items: items.map((event) =>
        this.view(
          { ...event, parts: parts.filter((p) => p.eventId === event.id) },
          actor,
          device,
        ),
      ),
      nextOffset: page.length > limit ? offset + limit : null,
    };
  }

  async update(
    id: string,
    actor: Actor,
    changes: EventInput,
  ): Promise<EventView> {
    const event = await this.editable(id, actor);
    const device = event.ownership as Ownership;
    this.check({ ...changes, type: changes.type ?? event.type });
    const saved = await this.dataSource.transaction(async (manager) => {
      Object.assign(event, this.fields(changes));
      if (changes.type !== undefined) event.type = changes.type;
      if (changes.occurredAt !== undefined) event.occurredAt = changes.occurredAt;
      if (changes.parts !== undefined) {
        await manager.delete(DeviceEventPart, { eventId: event.id });
        event.parts = changes.parts.map((part) =>
          manager.create(DeviceEventPart, { ...this.part(part), eventId: event.id }),
        );
      }
      return manager.save(event);
    });
    if (!saved.parts) {
      saved.parts = await this.parts.find({ where: { eventId: saved.id } });
    }
    return this.view(saved, actor, device);
  }

  async remove(id: string, actor: Actor): Promise<{ success: true }> {
    const event = await this.editable(id, actor);
    // Its parts go with it, by cascade.
    await this.events.delete(event.id);
    return { success: true };
  }

  /**
   * Writes a repair journey into its device's history: its issue once tied,
   * its repair once answered, each at most once (§6.15). Nothing when the
   * device has left its owner or been archived since.
   */
  async recordJourney(
    userId: number,
    ownershipId: string,
    step: JourneyStep,
    journey: JourneyRecord,
  ): Promise<{ entries: number }> {
    return this.dataSource.transaction(async (manager) => {
      const device = await manager.findOne(Ownership, {
        where: { id: ownershipId, userId, archivedAt: IsNull() },
      });
      if (!device) return { entries: 0 };
      let entries = 0;
      let status: string | null = null;
      if (step === 'linked') {
        const issues = (journey.issues ?? []).filter((i) => typeof i === 'string');
        const added = await this.addOnce(manager, device, journey.id, {
          type: DeviceEventType.Issue,
          occurredAt: dayOf(new Date(journey.journeyDate)) as string,
          notes: journey.problem,
          data: issues.length ? { issues: issues.slice(0, 30) } : null,
        });
        entries += added;
        // Still waiting for its answer: the device is broken now.
        if (added && !journey.outcome && device.status === DeviceStatus.InUse) {
          status = DeviceStatus.Broken;
        }
      }
      if (REPAIRED.includes(journey.outcome ?? '')) {
        const added = await this.addOnce(manager, device, journey.id, {
          type: DeviceEventType.Repair,
          occurredAt: dayOf(new Date(journey.declaredAt ?? Date.now())) as string,
          notes: journey.repairSolution,
          data: { outcome: journey.outcome, solutionTag: journey.solutionTag ?? null },
        });
        entries += added;
        // Answered now, and not changed by hand in the meantime.
        if (added && step === 'declared' && device.status === DeviceStatus.Broken) {
          status = DeviceStatus.InUse;
        }
      }
      if (status) await this.recordStatus(manager, device, status, { userId });
      return { entries };
    });
  }

  /** 1 when the entry is new, 0 when the journey already wrote it. */
  private async addOnce(
    manager: EntityManager,
    device: Ownership,
    journeyId: string,
    entry: { type: string; occurredAt: string; notes?: string | null; data: object | null },
  ): Promise<number> {
    const rows: unknown[] = await manager.query(
      `INSERT INTO "device_events"
         ("ownershipId", "type", "occurredAt", "notes", "data", "source", "authorUserId", "journeyId")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT DO NOTHING
       RETURNING "id"`,
      [
        device.id,
        entry.type,
        entry.occurredAt,
        entry.notes?.trim() || null,
        entry.data ? JSON.stringify(entry.data) : null,
        DeviceEventSource.UserReported,
        device.userId,
        journeyId,
      ],
    );
    return rows.length;
  }

  /** The overview's figures, interventions only. */
  async indicators(device: Ownership): Promise<Indicators> {
    const system = { system: SYSTEM_EVENT_TYPES };
    // The holding space's own entries, the ones whose time and cost it sees.
    const own = device.organizationId
      ? 'e.authorOrganizationId = :holder'
      : 'e.authorUserId = :holder AND e.authorOrganizationId IS NULL';
    const [totals, last, parts] = await Promise.all([
      this.events
        .createQueryBuilder('e')
        .select('COUNT(*)', 'interventions')
        .addSelect(
          `COALESCE(SUM(e.durationMinutes) FILTER (WHERE ${own}), 0)`,
          'minutes',
        )
        .addSelect(`COALESCE(SUM(e.cost) FILTER (WHERE ${own}), 0)`, 'cost')
        .where('e.ownershipId = :id', { id: device.id })
        .andWhere('e.type NOT IN (:...system)', system)
        .setParameter('holder', device.organizationId ?? device.userId)
        .getRawOne<{ interventions: string; minutes: string; cost: string }>(),
      this.events
        .createQueryBuilder('e')
        .where('e.ownershipId = :id', { id: device.id })
        .andWhere('e.type NOT IN (:...system)', system)
        .orderBy('e.occurredAt', 'DESC')
        .addOrderBy('e.createdAt', 'DESC')
        .take(1)
        .getOne(),
      this.parts
        .createQueryBuilder('p')
        .innerJoin('p.event', 'e')
        .where('e.ownershipId = :id', { id: device.id })
        .getCount(),
    ]);
    return {
      interventions: Number(totals?.interventions ?? 0),
      lastIntervention: last
        ? {
            type: last.type,
            occurredAt: last.occurredAt,
            description: last.description,
          }
        : null,
      partsReplaced: parts,
      minutesSpent: Number(totals?.minutes ?? 0),
      totalCost: Number(totals?.cost ?? 0),
    };
  }

  /** What the recipient of a transfer sees before answering: the latest interventions, without figures or notes. */
  async preview(
    device: Ownership,
    limit = 5,
  ): Promise<Pick<EventView, 'type' | 'occurredAt' | 'description'>[]> {
    const found = await this.events
      .createQueryBuilder('e')
      .where('e.ownershipId = :id', { id: device.id })
      .andWhere('e.type NOT IN (:...system)', { system: SYSTEM_EVENT_TYPES })
      .orderBy('e.occurredAt', 'DESC')
      .addOrderBy('e.createdAt', 'DESC')
      .take(limit)
      .getMany();
    return found.map((e) => ({
      type: e.type,
      occurredAt: dayOf(e.occurredAt) as string,
      description: e.description ?? null,
    }));
  }

  /** The list's columns: how many interventions, and the latest. */
  async summaries(
    ownershipIds: string[],
  ): Promise<Record<string, InterventionSummary>> {
    if (!ownershipIds.length) return {};
    const rows = await this.events
      .createQueryBuilder('e')
      .select('e.ownershipId', 'ownershipId')
      .addSelect('COUNT(*)', 'interventions')
      .addSelect('MAX(e.occurredAt)', 'lastInterventionAt')
      .where('e.ownershipId IN (:...ids)', { ids: ownershipIds })
      .andWhere('e.type NOT IN (:...system)', { system: SYSTEM_EVENT_TYPES })
      .groupBy('e.ownershipId')
      .getRawMany<{
        ownershipId: string;
        interventions: string;
        lastInterventionAt: string | Date | null;
      }>();
    return Object.fromEntries(
      rows.map((r) => [
        r.ownershipId,
        {
          interventions: Number(r.interventions),
          lastInterventionAt: dayOf(r.lastInterventionAt),
        },
      ]),
    );
  }

  /**
   * An event this actor may change, on a device they reach: their own entry,
   * or any of their organization's when they manage it.
   */
  private async editable(id: string, actor: Actor): Promise<DeviceEvent> {
    const event = await this.events.findOne({
      where: heldBy(actor).map((held) => ({ id, ownership: held })),
      relations: { parts: true, ownership: true },
    });
    if (!event) throw new NotFoundException(`Event ${id} not found`);
    if (
      SYSTEM_EVENT_TYPES.includes(event.type) ||
      !mayChange(actor, event.ownership as Ownership, event)
    ) {
      throw new ForbiddenException(
        'Only its author, or a manager of the organization, may change an event',
      );
    }
    return event;
  }

  private check(input: EventInput) {
    if (input.type !== undefined && !INTERVENTION_TYPES.includes(input.type)) {
      throw new BadRequestException(`Not an intervention: ${input.type}`);
    }
    if (input.occurredAt !== undefined && isFuture(input.occurredAt)) {
      throw new BadRequestException('An event cannot be in the future');
    }
  }

  private checkStatus(status: string) {
    if (!(Object.values(DeviceStatus) as string[]).includes(status)) {
      throw new BadRequestException(`Not a status: ${status}`);
    }
  }

  private async recordStatus(
    manager: EntityManager,
    device: Ownership,
    to: string,
    actor: Actor,
  ) {
    await manager.update(Ownership, device.id, {
      status: to,
      statusChangedAt: new Date(),
    });
    await manager.insert(DeviceEvent, {
      ownershipId: device.id,
      type: DeviceEventType.StatusChanged,
      occurredAt: today(),
      data: { from: device.status, to },
      source: DeviceEventSource.System,
      authorUserId: actor.userId,
      authorOrganizationId: device.organizationId ?? null,
    });
  }

  /** The optional fields given, `null` clearing one. */
  private fields(input: EventInput): Partial<DeviceEvent> {
    const keys = ['description', 'notes', 'cost', 'durationMinutes'] as const;
    return Object.fromEntries(
      keys.filter((k) => input[k] !== undefined).map((k) => [k, input[k]]),
    );
  }

  private part(part: PartInput): Partial<DeviceEventPart> {
    return {
      name: part.name,
      partNumber: part.partNumber ?? null,
      condition: part.condition ?? null,
    };
  }

  private view(
    event: DeviceEvent,
    actor: Actor,
    device: Pick<Ownership, 'userId' | 'organizationId'>,
  ): EventView {
    // Another space's figures and notes stay its own (§5).
    const own = ofHoldingSpace(device, event);
    return {
      id: event.id,
      type: event.type,
      occurredAt: dayOf(event.occurredAt) as string,
      description: event.description ?? null,
      notes: own ? (event.notes ?? null) : null,
      cost: own ? (event.cost ?? null) : null,
      durationMinutes: own ? (event.durationMinutes ?? null) : null,
      data: event.data ?? null,
      source: event.source,
      journeyId: own ? (event.journeyId ?? null) : null,
      parts: (event.parts ?? []).map(({ name, partNumber, condition }) => ({
        name,
        partNumber,
        condition,
      })),
      createdAt: event.createdAt,
      // Saved, updatedAt is the transaction's start, createdAt a moment later.
      edited:
        !!event.updatedAt &&
        new Date(event.updatedAt).getTime() > new Date(event.createdAt).getTime(),
      editable:
        !SYSTEM_EVENT_TYPES.includes(event.type) &&
        mayChange(actor, device, event),
    };
  }
}

// A date column comes back as "2024-03-18"; a MAX() of it may be a Date.
const dayOf = (value: string | Date | null): string | null =>
  value == null
    ? null
    : typeof value === 'string'
      ? value.slice(0, 10)
      : value.toISOString().slice(0, 10);
