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
// The organization's own entries ($1), held or passed on since.
const OWN = 'e."authorOrganizationId" = $1';
// A device it archived itself counts no more; one archived after it left still does.
const KEPT = '(o."archivedAt" IS NULL OR o."organizationId" IS DISTINCT FROM $1)';
const ARRIVALS: string[] = [DeviceEventType.Registered, DeviceEventType.Transferred];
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
  /** Still in this space: an organization's entry may be on a device it passed on. */
  held: boolean;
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
 * A space's dashboard (docs/device-tracking.md §6.7), in SQL aggregates. What
 * waits is counted on the devices it holds now; what an organization did, on
 * its own entries, including devices it has passed on.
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
   * its own, as recorded: not those a device came with. A device passed on
   * keeps its entries here, without its new holder's nickname.
   */
  private recent(held: Held, organization: boolean): Promise<DashboardEntry[]> {
    const columns = `o.code, o."modelId", e.type, e."occurredAt"::text AS "occurredAt",
              e."createdAt", e.description, e.data, e."authorUserId"`;
    return organization
      ? this.db.query(
          `SELECT ${columns}, o."organizationId" IS NOT DISTINCT FROM $1 AS held,
                  CASE WHEN o."organizationId" IS NOT DISTINCT FROM $1 THEN o.nickname END AS nickname
             FROM device_events e JOIN ownerships o ON o.id = e."ownershipId"
            WHERE ${OWN} AND ${KEPT}
            ORDER BY e."createdAt" DESC, e.id DESC
            LIMIT 10`,
          [held.id],
        )
      : this.db.query(
          `SELECT ${columns}, true AS held, o.nickname
             FROM device_events e JOIN ownerships o ON o.id = e."ownershipId"
            WHERE ${held.where} AND e.type <> ALL($2::text[])
            ORDER BY e."occurredAt" DESC, e."createdAt" DESC, e.id DESC
            LIMIT 5`,
          [held.id, SYSTEM_EVENT_TYPES],
        );
  }

  private async organizationFigures(held: Held, since: string): Promise<OrganizationFigures> {
    const [received, month, released, sale, stale, repaired, parts] = await Promise.all([
      // Registered here, or transferred in: the entry is its own either way.
      this.db.query(
        `SELECT COUNT(DISTINCT e."ownershipId")::int AS count
           FROM device_events e JOIN ownerships o ON o.id = e."ownershipId"
          WHERE ${OWN} AND ${KEPT} AND e.type = ANY($2::text[])
            AND e."createdAt" >= now() - interval '30 days'`,
        [held.id, ARRIVALS],
      ),
      // The organization's own entries: not those a device came with.
      this.db.query(
        `SELECT COUNT(*)::int AS interventions,
                COALESCE(SUM(e."durationMinutes"), 0)::int AS minutes,
                COALESCE(SUM(e.cost), 0)::float8 AS cost
           FROM device_events e JOIN ownerships o ON o.id = e."ownershipId"
          WHERE ${OWN} AND ${KEPT} AND e.type <> ALL($2::text[]) AND e."occurredAt" >= $3::date`,
        [held.id, SYSTEM_EVENT_TYPES, daysAgo(30)],
      ),
      // Gone or recycled by it, or transferred out: that entry is the new holder's.
      this.db.query(
        `SELECT COUNT(DISTINCT e."ownershipId")::int AS count
           FROM device_events e JOIN ownerships o ON o.id = e."ownershipId"
          WHERE ${KEPT} AND e."occurredAt" >= $3::date
            AND ((${OWN} AND e.type = 'status_changed' AND e.data->>'to' = ANY($2::text[]))
              OR (e.type = 'transferred' AND (e.data->'from'->>'organizationId')::uuid = $1))`,
        [held.id, RELEASED_TO, daysAgo(30)],
      ),
      // From its latest arrival there to its first "ready for sale" after it.
      this.db.query(
        `SELECT AVG(EXTRACT(EPOCH FROM (f.first - a.arrived)) / 86400)::float8 AS days,
                COUNT(*)::int AS devices
           FROM (SELECT t."ownershipId", MAX(t."createdAt") AS arrived
                   FROM device_events t
                  WHERE t."authorOrganizationId" = $1 AND t.type = ANY($2::text[])
                  GROUP BY t."ownershipId") a
           JOIN ownerships o ON o.id = a."ownershipId"
           CROSS JOIN LATERAL (SELECT MIN(e."createdAt") AS first FROM device_events e
                                WHERE e."ownershipId" = o.id AND ${OWN}
                                  AND e.type = 'status_changed' AND e.data->>'to' = 'ready_for_sale'
                                  AND e."createdAt" >= a.arrived) f
          WHERE ${KEPT} AND f.first >= now() - interval '90 days'`,
        [held.id, ARRIVALS],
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
          WHERE ${KEPT} AND o.id IN (
            SELECT e."ownershipId" FROM device_events e
             WHERE ${OWN} AND e.type = ANY($2::text[]) AND e."occurredAt" >= $3::date)`,
        [held.id, REPAIRS, since],
      ),
      this.db.query(
        `SELECT COUNT(*)::int AS count
           FROM device_event_parts p
           JOIN device_events e ON e.id = p."eventId"
           JOIN ownerships o ON o.id = e."ownershipId"
          WHERE ${OWN} AND ${KEPT} AND p.condition = ANY($2::text[])
            AND e."occurredAt" >= $3::date`,
        [held.id, REUSED, since],
      ),
    ]);
    const totals = month[0] ?? {};
    const staleRows: (StaleDevice & { total: number })[] = stale;
    return {
      month: {
        received: received[0]?.count ?? 0,
        released: released[0]?.count ?? 0,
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
