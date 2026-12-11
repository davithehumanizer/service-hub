import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { DataSource } from 'typeorm';
import {
  STALE_DAYS,
  STALE_STATUSES,
  TrackingDashboardService,
} from '../tracking-dashboard.service';
import { TrackingDashboardController } from '../tracking-dashboard.controller';
import { SYSTEM_EVENT_TYPES } from '../enums/device-event.enum';

const ORG = '0f9c2b4e-1d2a-4c3b-9e8f-7a6b5c4d3e2f';
const person = { userId: 7 };
const member = { userId: 7, organizationId: ORG, organizationCode: 'RC', orgRole: 'member' as const };

const daysAgo = (days: number) => {
  const day = new Date();
  day.setUTCDate(day.getUTCDate() - days);
  return day.toISOString().slice(0, 10);
};

describe('TrackingDashboardService', () => {
  const entry = {
    code: 'RC-7K3F9Q',
    modelId: 877165,
    nickname: null,
    type: 'repair',
    occurredAt: '2026-12-02',
    createdAt: new Date('2026-12-02T10:00:00Z'),
    description: 'Heating element replaced',
    data: null,
    authorUserId: 7,
  };
  const stale = {
    code: 'RC-AAAAAA',
    modelId: 12,
    nickname: 'Shop window',
    status: 'ready_for_sale',
    statusChangedAt: new Date('2026-10-01T00:00:00Z'),
    total: 3,
  };
  // Each aggregate is told apart by what it selects.
  const answer = (sql: string): object[] => {
    if (sql.includes('GROUP BY o.status')) {
      return [
        { status: 'in_repair', count: 2 },
        { status: 'ready_for_sale', count: 1 },
      ];
    }
    if (sql.includes('FROM device_events e JOIN ownerships o') && sql.includes('LIMIT')) return [entry];
    if (sql.includes('e."createdAt" >= now()')) return [{ count: 4 }];
    if (sql.includes(`->>'organizationId')::uuid`)) return [{ count: 2 }];
    if (sql.includes('AS interventions')) return [{ interventions: 6, minutes: 135, cost: 42.5 }];
    if (sql.includes('AS days')) return [{ days: 3.25, devices: 2 }];
    if (sql.includes('COUNT(*) OVER')) return [stale];
    if (sql.includes('SELECT o."modelId" FROM ownerships o')) return [{ modelId: 877165 }, { modelId: null }];
    if (sql.includes('device_event_parts')) return [{ count: 5 }];
    throw new Error(`Unexpected query: ${sql}`);
  };
  const db = { query: jest.fn(async (sql: string) => answer(sql)) };
  const service = new TrackingDashboardService(db as unknown as DataSource);
  const calls = () => db.query.mock.calls as unknown as [string, unknown[]][];
  const call = (part: string) => calls().find(([sql]) => sql.includes(part)) as [string, unknown[]];

  beforeEach(() => db.query.mockClear());

  it("gives a person their devices by status and their 5 latest interventions, nothing of an organization's", async () => {
    const dashboard = await service.dashboard(person);

    expect(dashboard).toEqual({
      space: 'personal',
      byStatus: { in_repair: 2, ready_for_sale: 1 },
      recent: [entry],
      organization: null,
    });
    expect(calls()).toHaveLength(2);
    for (const [sql, params] of calls()) {
      expect(sql).toContain('o."userId" = $1 AND o."archivedAt" IS NULL');
      expect(params[0]).toBe(7);
    }
    const [recent, params] = call('LIMIT');
    expect(recent).toContain('e.type <> ALL($2::text[])');
    expect(recent).toContain('LIMIT 5');
    expect(recent).toContain('ORDER BY e."occurredAt" DESC');
    expect(params[1]).toEqual(SYSTEM_EVENT_TYPES);
  });

  it('gives an organization its figures: what waits on what it holds, what it did on its own entries', async () => {
    const dashboard = await service.dashboard(member, 'organization');

    for (const [, params] of calls()) expect(params[0]).toBe(ORG);
    for (const marker of ['GROUP BY o.status', 'COUNT(*) OVER']) {
      expect(call(marker)[0]).toContain('o."organizationId" = $1 AND o."archivedAt" IS NULL');
    }
    // Its own entries, not those a device came with, and still once passed on;
    // none on a device it archived itself.
    const work = [
      'LIMIT 10',
      'e."createdAt" >= now()',
      'AS interventions',
      `->>'organizationId')::uuid`,
      'AS days',
      'SELECT o."modelId" FROM ownerships o',
      'device_event_parts',
    ];
    for (const marker of work) {
      const [sql] = call(marker);
      expect(sql).toContain('e."authorOrganizationId" = $1');
      expect(sql).toContain('(o."archivedAt" IS NULL OR o."organizationId" IS DISTINCT FROM $1)');
      expect(sql).not.toContain('o."organizationId" = $1 AND o."archivedAt" IS NULL');
    }
    // Every entry, as it was recorded: status changes included.
    const [recent] = call('LIMIT 10');
    expect(recent).not.toContain('ALL($2');
    expect(recent).toContain('ORDER BY e."createdAt" DESC');
    // Registered or transferred in counts as received, and is timed from that arrival.
    expect(call('e."createdAt" >= now()')[1]).toEqual([ORG, ['registered', 'transferred']]);
    expect(call('AS days')[0]).toContain('e."createdAt" >= a.arrived');
    expect(call('AS days')[1]).toEqual([ORG, ['registered', 'transferred']]);
    expect(dashboard.organization).toEqual({
      month: { received: 4, released: 2, interventions: 6, minutesSpent: 135, cost: 42.5 },
      timeToSale: { averageDays: 3.25, devices: 2 },
      stale: {
        items: [
          {
            code: 'RC-AAAAAA',
            modelId: 12,
            nickname: 'Shop window',
            status: 'ready_for_sale',
            statusChangedAt: stale.statusChangedAt,
          },
        ],
        total: 3,
      },
      impact: { since: daysAgo(30), repairedModelIds: [877165, null], partsReused: 5 },
    });
  });

  it('counts time and cost of its own entries only, over the last 30 days', async () => {
    await service.dashboard(member, 'organization');
    const [sql, params] = call('AS interventions');
    expect(sql).toContain('e.type <> ALL($2::text[])');
    expect(params).toEqual([ORG, SYSTEM_EVENT_TYPES, daysAgo(30)]);
  });

  it('counts as released a device it let go or recycled, and one transferred out', async () => {
    await service.dashboard(member, 'organization');
    const [sql, params] = call(`->>'organizationId')::uuid`);
    expect(sql).toContain(`e.type = 'transferred' AND (e.data->'from'->>'organizationId')::uuid = $1`);
    expect(params).toEqual([ORG, ['left', 'recycled'], daysAgo(30)]);
  });

  it("names a device it passed on without its new holder's nickname", async () => {
    await service.dashboard(member, 'organization');
    const [sql] = call('LIMIT 10');
    expect(sql).toContain('o."organizationId" IS NOT DISTINCT FROM $1 AS held');
    expect(sql).toContain('CASE WHEN o."organizationId" IS NOT DISTINCT FROM $1 THEN o.nickname END');
  });

  it('lists what waits too long, the oldest first', async () => {
    await service.dashboard(member, 'organization');
    const [sql, params] = call('COUNT(*) OVER');
    expect(sql).toContain('ORDER BY o."statusChangedAt" ASC');
    expect(params).toEqual([ORG, STALE_STATUSES, STALE_DAYS]);
  });

  it('measures the impact since the day asked: repairs, and parts reused or refurbished', async () => {
    await service.dashboard(member, 'organization', '2026-11-01');
    expect(call('SELECT o."modelId" FROM ownerships o')[1]).toEqual([ORG, ['repair', 'part_replacement'], '2026-11-01']);
    expect(call('device_event_parts')[1]).toEqual([ORG, ['reused', 'refurbished'], '2026-11-01']);
  });

  it('has no average time to sale without a sale', async () => {
    db.query.mockImplementation(async (sql: string) =>
      sql.includes('AS days') ? [{ days: null, devices: 0 }] : answer(sql),
    );
    const dashboard = await service.dashboard(member, 'organization');
    expect(dashboard.organization?.timeToSale).toEqual({ averageDays: null, devices: 0 });
    db.query.mockImplementation(async (sql: string) => answer(sql));
  });

  it("refuses the organization's space to someone in none, and a day that is none or to come", async () => {
    await expect(service.dashboard(person, 'organization')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.dashboard(member, 'organization', '1 Nov')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.dashboard(member, 'organization', '2999-01-01')).rejects.toBeInstanceOf(BadRequestException);
    expect(db.query).not.toHaveBeenCalled();
  });

  it('answers over TCP, a refusal with its status', async () => {
    const controller = new TrackingDashboardController(service);
    await expect(controller.dashboard({ actor: person })).resolves.toMatchObject({ space: 'personal' });
    const refused = await controller
      .dashboard({ actor: person, space: 'organization' })
      .catch((e) => e);
    expect(refused).toBeInstanceOf(RpcException);
    expect(refused.getError()).toMatchObject({ message: 'NOT_IN_AN_ORGANIZATION', status: 403 });
  });
});
