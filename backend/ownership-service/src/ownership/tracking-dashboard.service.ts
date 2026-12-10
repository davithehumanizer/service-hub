import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { Actor, holderOf, Space } from './actor';
import { DeviceEventType, PartCondition, SYSTEM_EVENT_TYPES } from './enums/device-event.enum';
import { DeviceStatus } from './enums/device-status.enum';
import { isFuture } from './day';

/** Waiting longer than this in one of these statuses: to deal with. */
export const STALE_DAYS = 14;
export const STALE_STATUSES: string[] = [
  DeviceStatus.Received,
  DeviceStatus.Broken,
  DeviceStatus.InRepair,
  DeviceStatus.ReadyForSale,
];
const STALE_SHOWN = 8;
// The organization's own entries, on the devices it holds.
const OWN = 'e."authorOrganizationId" = o."organizationId"';
const RELEASED_TO: string[] = [DeviceStatus.Left, DeviceStatus.Recycled];
const REPAIRS: string[] = [DeviceEventType.Repair, DeviceEventType.PartReplacement];
const REUSED: string[] = [PartCondition.Reused, PartCondition.Refurbished];
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export interface DashboardEntry {
  code: string;
  modelId: number | null;
  nickname: string | null;
  type: string;
  occurredAt: string;
  createdAt: Date;
  description: string | null;
  /** `{from, to}` for a status change. */
  data: Record<string, unknown> | null;
  authorUserId: number;
}

export interface StaleDevice {
  code: string;
  modelId: number | null;
  nickname: string | null;
  status: string;
  statusChangedAt: Date;
}

export interface OrganizationFigures {
  /** The last 30 days. */
  month: {
    received: number;
    released: number;
    interventions: number;
    minutesSpent: number;
    cost: number;
  };
  /** From registration to the first "ready for sale", over 90 days. */
  timeToSale: { averageDays: number | null; devices: number };
  stale: { items: StaleDevice[]; total: number };
  /** Since the day asked: the gateway turns the models into CO2e. */
  impact: { since: string; repairedModelIds: (number | null)[]; partsReused: number };
}

export interface Dashboard {
  space: Space;
  byStatus: Record<string, number>;
  /** A person's latest interventions, or an organization's latest entries. */
  recent: DashboardEntry[];
  organization: OrganizationFigures | null;
}

const daysAgo = (days: number) => {
  const day = new Date();
  day.setUTCDate(day.getUTCDate() - days);
  return day.toISOString().slice(0, 10);
};

/**
 * A space's dashboard (docs/device-tracking.md §6.7), in SQL aggregates over
 * the devices it holds now; an archived device counts no more.
 */
@Injectable()
export class TrackingDashboardService {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  async dashboard(actor: Actor, space: Space = 'personal', since?: string): Promise<Dashboard> {
    const holder = holderOf(actor, space);
    if (since !== undefined && (!DAY.test(since) || isFuture(since))) {
      throw new BadRequestException(`Not a day: ${since}`);
    }
    // The column comes from this list, never from the caller.
    const held: Held = holder.organizationId
      ? { where: 'o."organizationId" = $1 AND o."archivedAt" IS NULL', id: holder.organizationId }
      : { where: 'o."userId" = $1 AND o."archivedAt" IS NULL', id: actor.userId };
    const organization = space === 'organization';
    const [byStatus, recent, figures] = await Promise.all([
      this.byStatus(held),
      this.recent(held, organization),
      organization ? this.organizationFigures(held, since ?? daysAgo(30)) : null,
    ]);
    return { space, byStatus, recent, organization: figures };
  }

  private async byStatus(held: Held): Promise<Record<string, number>> {
    const rows: { status: string; count: number }[] = await this.db.query(
      `SELECT o.status, COUNT(*)::int AS count FROM ownerships o WHERE ${held.where} GROUP BY o.status`,
      [held.id],
    );
    return Object.fromEntries(rows.map((r) => [r.status, r.count]));
  }

  /**
   * A person's 5 latest interventions; an organization's 10 latest entries of
   * its own, as recorded: not those a device came with.
   */
  private recent(held: Held, organization: boolean): Promise<DashboardEntry[]> {
    return this.db.query(
      `SELECT o.code, o."modelId", o.nickname, e.type, e."occurredAt"::text AS "occurredAt",
              e."createdAt", e.description, e.data, e."authorUserId"
         FROM device_events e JOIN ownerships o ON o.id = e."ownershipId"
        WHERE ${held.where} ${organization ? `AND ${OWN}` : 'AND e.type <> ALL($2::text[])'}
        ORDER BY ${organization ? 'e."createdAt" DESC' : 'e."occurredAt" DESC, e."createdAt" DESC'}, e.id DESC
        LIMIT ${organization ? 10 : 5}`,
      organization ? [held.id] : [held.id, SYSTEM_EVENT_TYPES],
    );
  }

  private async organizationFigures(held: Held, since: string): Promise<OrganizationFigures> {
    const [received, month, sale, stale, repaired, parts] = await Promise.all([
      // Registered here, or transferred in.
      this.db.query(
        `SELECT COUNT(*)::int AS count FROM ownerships o
          WHERE ${held.where} AND (o."createdAt" >= now() - interval '30 days'
             OR EXISTS (SELECT 1 FROM device_events t
                         WHERE t."ownershipId" = o.id AND t.type = 'transferred'
                           AND t."authorOrganizationId" = o."organizationId"
                           AND t."createdAt" >= now() - interval '30 days'))`,
        [held.id],
      ),
      // The organization's own entries: not those a device came with.
      this.db.query(
        `SELECT COUNT(*) FILTER (WHERE e.type <> ALL($2::text[]))::int AS interventions,
                COALESCE(SUM(e."durationMinutes") FILTER (WHERE e.type <> ALL($2::text[])), 0)::int AS minutes,
                COALESCE(SUM(e.cost) FILTER (WHERE e.type <> ALL($2::text[])), 0)::float8 AS cost,
                COUNT(DISTINCT e."ownershipId") FILTER (
                  WHERE e.type = 'status_changed' AND e.data->>'to' = ANY($3::text[]))::int AS released
           FROM device_events e JOIN ownerships o ON o.id = e."ownershipId"
          WHERE ${held.where} AND ${OWN} AND e."occurredAt" >= $4::date`,
        [held.id, SYSTEM_EVENT_TYPES, RELEASED_TO, daysAgo(30)],
      ),
      // From its arrival in this space: registered here, or its latest transfer in.
      this.db.query(
        `SELECT AVG(EXTRACT(EPOCH FROM (f.first - a.arrived)) / 86400)::float8 AS days,
                COUNT(*)::int AS devices
           FROM ownerships o
           CROSS JOIN LATERAL (SELECT COALESCE(MAX(t."createdAt"), o."createdAt") AS arrived
                                 FROM device_events t
                                WHERE t."ownershipId" = o.id AND t.type = 'transferred') a
           CROSS JOIN LATERAL (SELECT MIN(e."createdAt") AS first FROM device_events e
                                WHERE e."ownershipId" = o.id AND e.type = 'status_changed'
                                  AND e.data->>'to' = 'ready_for_sale'
                                  AND e."createdAt" >= a.arrived) f
          WHERE ${held.where} AND f.first >= now() - interval '90 days'`,
        [held.id],
      ),
      this.db.query(
        `SELECT o.code, o."modelId", o.nickname, o.status, o."statusChangedAt",
                COUNT(*) OVER ()::int AS total
           FROM ownerships o
          WHERE ${held.where} AND o.status = ANY($2::text[])
            AND o."statusChangedAt" < now() - make_interval(days => $3)
          ORDER BY o."statusChangedAt" ASC
          LIMIT ${STALE_SHOWN}`,
        [held.id, STALE_STATUSES, STALE_DAYS],
      ),
      this.db.query(
        `SELECT o."modelId" FROM ownerships o
          WHERE ${held.where} AND EXISTS (
            SELECT 1 FROM device_events e
             WHERE e."ownershipId" = o.id AND ${OWN}
               AND e.type = ANY($2::text[]) AND e."occurredAt" >= $3::date)`,
        [held.id, REPAIRS, since],
      ),
      this.db.query(
        `SELECT COUNT(*)::int AS count
           FROM device_event_parts p
           JOIN device_events e ON e.id = p."eventId"
           JOIN ownerships o ON o.id = e."ownershipId"
          WHERE ${held.where} AND ${OWN} AND p.condition = ANY($2::text[])
            AND e."occurredAt" >= $3::date`,
        [held.id, REUSED, since],
      ),
    ]);
    const totals = month[0] ?? {};
    const staleRows: (StaleDevice & { total: number })[] = stale;
    return {
      month: {
        received: received[0]?.count ?? 0,
        released: totals.released ?? 0,
        interventions: totals.interventions ?? 0,
        minutesSpent: totals.minutes ?? 0,
        cost: totals.cost ?? 0,
      },
      timeToSale: {
        averageDays: sale[0]?.devices ? sale[0].days : null,
        devices: sale[0]?.devices ?? 0,
      },
      stale: {
        items: staleRows.map((r) => ({
          code: r.code,
          modelId: r.modelId,
          nickname: r.nickname,
          status: r.status,
          statusChangedAt: r.statusChangedAt,
        })),
        total: staleRows[0]?.total ?? 0,
      },
      impact: {
        since,
        repairedModelIds: repaired.map((r: { modelId: number | null }) => r.modelId),
        partsReused: parts[0]?.count ?? 0,
      },
    };
  }
}

type Held = { where: string; id: string | number };
