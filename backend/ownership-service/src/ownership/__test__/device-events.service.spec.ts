import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { In, IsNull } from 'typeorm';
import { DeviceEventsService } from '../device-events.service';
import { DeviceEventsController } from '../device-events.controller';
import { OwnershipSubscriber } from '../ownership.subscriber';
import { Ownership } from '../ownership.entity';
import { DeviceEvent } from '../device-event.entity';
import { DeviceEventPart } from '../device-event-part.entity';

/** A query builder that records what it is asked and answers `result`. */
const builder = (result: { many?: unknown[]; one?: unknown; raw?: unknown; count?: number }) => {
  const calls: { method: string; args: unknown[] }[] = [];
  const qb: Record<string, jest.Mock> = {};
  for (const m of [
    'where',
    'andWhere',
    'select',
    'addSelect',
    'setParameter',
    'innerJoin',
    'orderBy',
    'addOrderBy',
    'groupBy',
    'skip',
    'take',
  ]) {
    qb[m] = jest.fn((...args: unknown[]) => {
      calls.push({ method: m, args });
      return qb;
    });
  }
  qb.getMany = jest.fn(async () => result.many ?? []);
  qb.getOne = jest.fn(async () => result.one ?? null);
  qb.getRawOne = jest.fn(async () => result.raw);
  qb.getRawMany = jest.fn(async () => result.raw ?? []);
  qb.getCount = jest.fn(async () => result.count ?? 0);
  return { qb, calls };
};

const tomorrowPlus = (days: number) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

const ORG = '0f9c2b4e-1d2a-4c3b-9e8f-7a6b5c4d3e2f';
const person = { userId: 42 };
const member = (userId: number, orgRole: 'manager' | 'member' = 'member') => ({
  userId,
  organizationId: ORG,
  organizationCode: 'RC',
  orgRole,
});

describe('DeviceEventsService', () => {
  const device = { id: 'o1', code: 'SH-7K3F9Q', status: 'in_use', userId: 42, organizationId: null } as Ownership;
  const orgDevice = { id: 'o2', code: 'RC-7K3F9Q', status: 'received', userId: null, organizationId: ORG } as Ownership;
  const created = new Date('2026-12-01T10:00:00.000Z');
  const manager = {
    create: jest.fn((_: unknown, d: object) => ({ ...d })),
    save: jest.fn(async (d: object): Promise<object> => ({ id: 'e1', createdAt: created, updatedAt: created, ...d })),
    update: jest.fn(),
    insert: jest.fn(),
    delete: jest.fn(),
    findOne: jest.fn(),
    query: jest.fn(async (): Promise<unknown[]> => [{ id: 'e1' }]),
  };
  const dataSource = { transaction: jest.fn(async (work: (m: typeof manager) => unknown) => work(manager)) };
  const events = { createQueryBuilder: jest.fn(), findOne: jest.fn(), delete: jest.fn() };
  const parts = { find: jest.fn(async () => []), createQueryBuilder: jest.fn() };
  const devices = { get: jest.fn(async (): Promise<Ownership> => device) };
  const attachments = { ofEvents: jest.fn(async (): Promise<object> => ({})), keysOfEvent: jest.fn(async () => [] as string[]) };
  let service: DeviceEventsService;
  let controller: DeviceEventsController;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new DeviceEventsService(events as never, parts as never, dataSource as never, devices as never);
    controller = new DeviceEventsController(service, attachments as never);
  });

  it('adds an intervention the holder reports, with its parts', async () => {
    const event = await controller.add({
      code: 'SH-7K3F9Q',
      actor: person,
      event: {
        type: 'repair',
        occurredAt: '2026-11-30',
        description: 'Screen replaced',
        cost: 89.9,
        parts: [{ name: 'Screen' }],
      },
    });

    expect(manager.create).toHaveBeenCalledWith(DeviceEventPart, { name: 'Screen', partNumber: null, condition: null });
    expect(manager.save.mock.calls[0][0]).toMatchObject({
      ownershipId: 'o1',
      type: 'repair',
      source: 'user_reported',
      authorUserId: 42,
      authorOrganizationId: null,
      description: 'Screen replaced',
      cost: 89.9,
    });
    // The fields not given are not written as undefined.
    expect(manager.save.mock.calls[0][0]).not.toHaveProperty('notes');
    expect(event).toMatchObject({
      id: 'e1',
      occurredAt: '2026-11-30',
      parts: [{ name: 'Screen', partNumber: null, condition: null }],
      edited: false,
      editable: true,
      attachments: [],
    });
    expect(manager.update).not.toHaveBeenCalled();
  });

  it("records an organization's entries as verified, in its name", async () => {
    devices.get.mockResolvedValueOnce(orgDevice);
    const event = await service.add('RC-7K3F9Q', member(7), {
      type: 'issue',
      occurredAt: '2026-11-30',
      status: 'in_repair',
    });
    expect(manager.save.mock.calls[0][0]).toMatchObject({
      source: 'verified',
      authorUserId: 7,
      authorOrganizationId: ORG,
    });
    expect(manager.insert.mock.calls[0][1]).toMatchObject({ authorUserId: 7, authorOrganizationId: ORG });
    expect(event.editable).toBe(true);
  });

  it('changes the status after an intervention, and records it', async () => {
    await service.add('SH-7K3F9Q', person, { type: 'issue', occurredAt: '2026-11-30', status: 'broken' });

    expect(manager.update).toHaveBeenCalledWith(Ownership, 'o1', {
      status: 'broken',
      statusChangedAt: expect.any(Date),
    });
    expect(manager.insert).toHaveBeenCalledWith(
      DeviceEvent,
      expect.objectContaining({
        type: 'status_changed',
        data: { from: 'in_use', to: 'broken' },
        source: 'system',
        authorUserId: 42,
        authorOrganizationId: null,
      }),
    );
  });

  it('records nothing when the status does not change', async () => {
    await service.add('SH-7K3F9Q', person, { type: 'issue', occurredAt: '2026-11-30', status: 'in_use' });
    expect(manager.insert).not.toHaveBeenCalled();

    expect(await service.changeStatus('SH-7K3F9Q', person, 'in_use')).toBe(device);
    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
  });

  it('refuses a system type, a date later than tomorrow, and a status that is not one', async () => {
    await expect(service.add('SH-7K3F9Q', person, { type: 'registered', occurredAt: '2026-11-30' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(service.add('SH-7K3F9Q', person, { type: 'repair', occurredAt: tomorrowPlus(2) })).rejects.toThrow(
      'future',
    );
    await expect(service.changeStatus('SH-7K3F9Q', person, 'lost')).rejects.toThrow('Not a status');
    expect(dataSource.transaction).not.toHaveBeenCalled();

    // A user ahead of UTC may enter their today.
    await service.add('SH-7K3F9Q', person, { type: 'repair', occurredAt: tomorrowPlus(1) });
    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
  });

  it('changes the status on its own and gives the device back', async () => {
    devices.get.mockResolvedValueOnce(device).mockResolvedValueOnce({ ...device, status: 'in_repair' });
    const changed = await controller.changeStatus({ code: 'SH-7K3F9Q', actor: person, status: 'in_repair' });
    expect(changed.status).toBe('in_repair');
    expect(manager.insert.mock.calls[0][1].data).toEqual({ from: 'in_use', to: 'in_repair' });
  });

  it('reads the history the latest first, a page at a time, with each entry’s parts', async () => {
    const rows = Array.from({ length: 3 }, (_, i) => ({
      id: `e${i}`,
      type: i ? 'repair' : 'registered',
      occurredAt: '2026-11-30',
      source: i ? 'user_reported' : 'system',
      authorUserId: 42,
      createdAt: created,
      updatedAt: i === 1 ? new Date('2026-12-02') : created,
    }));
    const { qb, calls } = builder({ many: rows });
    events.createQueryBuilder.mockReturnValue(qb);
    parts.find.mockResolvedValueOnce([{ eventId: 'e1', name: 'Battery', partNumber: null, condition: 'new' }] as never);
    attachments.ofEvents.mockResolvedValueOnce({ e1: [{ id: 'a1' }] });

    const page = await controller.timeline({
      code: 'SH-7K3F9Q',
      actor: person,
      query: { type: 'repair', source: 'user_reported', offset: 4, limit: 2 },
    });

    expect(calls).toContainEqual({ method: 'andWhere', args: ['e.type = :type', { type: 'repair' }] });
    expect(calls).toContainEqual({ method: 'andWhere', args: ['e.source = :source', { source: 'user_reported' }] });
    expect(calls.filter((c) => c.method.endsWith('rderBy')).map((c) => c.args[0])).toEqual([
      'e.occurredAt',
      'e.createdAt',
      'e.id',
    ]);
    expect(calls).toContainEqual({ method: 'skip', args: [4] });
    expect(calls).toContainEqual({ method: 'take', args: [3] });
    expect(parts.find).toHaveBeenCalledWith({ where: { eventId: In(['e0', 'e1']) } });
    expect(page.nextOffset).toBe(6);
    expect(page.items.map((e) => [e.id, e.editable, e.edited, e.parts.length])).toEqual([
      ['e0', false, false, 0],
      ['e1', true, true, 1],
    ]);
    expect(attachments.ofEvents).toHaveBeenCalledWith(['e0', 'e1'], person);
    expect(page.items.map((e) => e.attachments)).toEqual([[], [{ id: 'a1' }]]);
  });

  it("lets a manager change the organization's entries, a member only theirs, nobody a former holder's", async () => {
    devices.get.mockResolvedValue(orgDevice);
    const entry = (authorUserId: number, authorOrganizationId: string | null) => ({
      id: `e${authorUserId}`,
      type: 'repair',
      occurredAt: '2026-11-30',
      source: 'verified',
      authorUserId,
      authorOrganizationId,
      createdAt: created,
      updatedAt: created,
    });
    const editable = async (actor: ReturnType<typeof member>) => {
      events.createQueryBuilder.mockReturnValue(
        builder({ many: [entry(7, ORG), entry(8, ORG), entry(42, null)] }).qb,
      );
      const page = await service.timeline('RC-7K3F9Q', actor);
      return page.items.map((e) => e.editable);
    };

    expect(await editable(member(7))).toEqual([true, false, false]);
    expect(await editable(member(9, 'manager'))).toEqual([true, true, false]);
    // Its author, back as a member: the person's entry stays theirs no more.
    expect(await editable(member(42, 'manager'))).toEqual([true, true, false]);
    devices.get.mockReset();
    devices.get.mockResolvedValue(device);
  });

  it("keeps another space's cost, notes and time from the device's new holder", async () => {
    devices.get.mockResolvedValueOnce(orgDevice);
    const entry = (id: string, authorUserId: number, authorOrganizationId: string | null) => ({
      id,
      type: 'repair',
      occurredAt: '2026-11-30',
      description: 'Screen replaced',
      notes: 'Paid cash',
      cost: 45,
      durationMinutes: 30,
      source: 'user_reported',
      authorUserId,
      authorOrganizationId,
      journeyId: `j-${id}`,
      createdAt: created,
      updatedAt: created,
    });
    events.createQueryBuilder.mockReturnValue(
      builder({ many: [entry('mine', 7, ORG), entry('before', 42, null)] }).qb,
    );
    const page = await service.timeline('RC-7K3F9Q', member(7));
    expect(page.items[0]).toMatchObject({ notes: 'Paid cash', cost: 45, durationMinutes: 30, journeyId: 'j-mine' });
    expect(page.items[1]).toMatchObject({
      description: 'Screen replaced',
      notes: null,
      cost: null,
      durationMinutes: null,
      // Someone else's repair journey.
      journeyId: null,
    });
  });

  it("previews a device's latest interventions without figures or notes", async () => {
    const { qb, calls } = builder({
      many: [{ type: 'repair', occurredAt: '2026-11-30', description: 'Hinge', notes: 'x', cost: 9 }],
    });
    events.createQueryBuilder.mockReturnValue(qb);
    expect(await service.preview(device)).toEqual([
      { type: 'repair', occurredAt: '2026-11-30', description: 'Hinge' },
    ]);
    expect(calls).toContainEqual({ method: 'take', args: [5] });
  });

  it('has no next page at the end, and reads no parts for an empty one', async () => {
    const { qb } = builder({ many: [] });
    events.createQueryBuilder.mockReturnValue(qb);
    expect(await service.timeline('SH-7K3F9Q', person)).toEqual({ items: [], nextOffset: null });
    expect(parts.find).not.toHaveBeenCalled();
  });

  it('changes an event’s fields and replaces its parts', async () => {
    events.findOne.mockResolvedValue({
      id: 'e1',
      type: 'repair',
      occurredAt: '2026-11-30',
      description: 'Old',
      authorUserId: 42,
      parts: [{ name: 'Old part' }],
      ownership: device,
    });
    manager.save.mockImplementationOnce(async (d: object) => d);

    const event = await controller.update({
      id: 'e1',
      actor: person,
      changes: { description: null, cost: 20, parts: [{ name: 'Battery', condition: 'reused' }] },
    });

    expect(events.findOne.mock.calls[0][0]).toEqual({
      where: [{ id: 'e1', ownership: { userId: 42, archivedAt: IsNull() } }],
      relations: { parts: true, ownership: true },
    });
    expect(manager.delete).toHaveBeenCalledWith(DeviceEventPart, { eventId: 'e1' });
    expect(event).toMatchObject({
      type: 'repair',
      description: null,
      cost: 20,
      parts: [{ name: 'Battery', partNumber: null, condition: 'reused' }],
      editable: true,
    });
  });

  it('keeps the parts when they are not sent', async () => {
    events.findOne.mockResolvedValue({ id: 'e1', type: 'repair', occurredAt: '2026-11-30', authorUserId: 42, ownership: device });
    manager.save.mockImplementationOnce(async (d: object) => ({ ...d, parts: undefined }));
    parts.find.mockResolvedValueOnce([{ eventId: 'e1', name: 'Screen' }] as never);

    const event = await service.update('e1', person, { type: 'maintenance', occurredAt: '2026-11-29' });

    expect(manager.delete).not.toHaveBeenCalled();
    expect(event).toMatchObject({ type: 'maintenance', occurredAt: '2026-11-29', parts: [{ name: 'Screen' }] });
  });

  it('lets only its author change or delete an entry, never a system one', async () => {
    events.findOne.mockResolvedValue({ id: 'e1', type: 'repair', authorUserId: 7, ownership: device });
    await expect(service.update('e1', person, {})).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.remove('e1', person)).rejects.toBeInstanceOf(ForbiddenException);

    events.findOne.mockResolvedValue({ id: 'e1', type: 'status_changed', authorUserId: 42, ownership: device });
    await expect(service.remove('e1', person)).rejects.toThrow('Only its author');

    events.findOne.mockResolvedValue(null);
    await expect(controller.remove({ id: 'e1', actor: person })).rejects.toEqual(
      new RpcException({ message: 'Event e1 not found', status: 404 }),
    );
    await expect(service.update('e1', person, {})).rejects.toBeInstanceOf(NotFoundException);
    expect(events.delete).not.toHaveBeenCalled();
  });

  it("finds a member's events on their own devices and on the organization's", async () => {
    events.findOne.mockResolvedValue(null);
    await expect(service.remove('e1', member(7))).rejects.toBeInstanceOf(NotFoundException);
    expect(events.findOne.mock.calls[0][0].where).toEqual([
      { id: 'e1', ownership: { userId: 7, archivedAt: IsNull() } },
      { id: 'e1', ownership: { organizationId: ORG, archivedAt: IsNull() } },
    ]);
  });

  it("lets a manager delete a member's entry of the organization", async () => {
    events.findOne.mockResolvedValue({
      id: 'e1',
      type: 'repair',
      authorUserId: 7,
      authorOrganizationId: ORG,
      ownership: orgDevice,
    });
    await expect(service.remove('e1', member(8))).rejects.toThrow('or a manager');
    expect(await service.remove('e1', member(9, 'manager'))).toEqual({ success: true });
  });

  it('refuses to turn an event into a system one', async () => {
    events.findOne.mockResolvedValue({ id: 'e1', type: 'repair', authorUserId: 42, ownership: device });
    await expect(service.update('e1', person, { type: 'transferred' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('deletes its author’s entry', async () => {
    events.findOne.mockResolvedValue({ id: 'e1', type: 'repair', authorUserId: 42, ownership: device });
    expect(await service.remove('e1', person)).toEqual({ success: true });
    expect(events.delete).toHaveBeenCalledWith('e1');
  });

  it('gives back the keys of the files of an entry it deletes', async () => {
    events.findOne.mockResolvedValue({ id: 'e1', type: 'repair', authorUserId: 42, ownership: device });
    attachments.keysOfEvent.mockResolvedValueOnce(['private/tracking/a.pdf']);
    expect(await controller.remove({ id: 'e1', actor: person })).toEqual({
      success: true,
      storageKeys: ['private/tracking/a.pdf'],
    });
  });

  it('counts the interventions, and the time and cost the holder entered only', async () => {
    const totals = builder({ raw: { interventions: '3', minutes: '95', cost: '120.50' } });
    const last = builder({ one: { type: 'repair', occurredAt: '2026-11-30', description: 'Screen' } });
    const count = builder({ count: 2 });
    events.createQueryBuilder.mockReturnValueOnce(totals.qb).mockReturnValueOnce(last.qb);
    parts.createQueryBuilder.mockReturnValue(count.qb);

    expect(await service.indicators(device)).toEqual({
      interventions: 3,
      lastIntervention: { type: 'repair', occurredAt: '2026-11-30', description: 'Screen' },
      partsReplaced: 2,
      minutesSpent: 95,
      totalCost: 120.5,
    });
    const selects = totals.calls.filter((c) => c.method === 'addSelect').map((c) => c.args[0] as string);
    expect(selects.every((s) => s.includes('e.authorUserId = :holder AND e.authorOrganizationId IS NULL'))).toBe(true);
    expect(totals.calls).toContainEqual({ method: 'setParameter', args: ['holder', 42] });
    expect(totals.calls).toContainEqual({
      method: 'andWhere',
      args: ['e.type NOT IN (:...system)', { system: ['registered', 'status_changed', 'transferred'] }],
    });
  });

  it("counts an organization's time and cost, whichever member entered them", async () => {
    const totals = builder({ raw: { interventions: '1', minutes: '30', cost: '0' } });
    events.createQueryBuilder.mockReturnValueOnce(totals.qb).mockReturnValueOnce(builder({}).qb);
    parts.createQueryBuilder.mockReturnValue(builder({}).qb);

    await service.indicators(orgDevice);

    const selects = totals.calls.filter((c) => c.method === 'addSelect').map((c) => c.args[0] as string);
    expect(selects.every((s) => s.includes('e.authorOrganizationId = :holder'))).toBe(true);
    expect(totals.calls).toContainEqual({ method: 'setParameter', args: ['holder', ORG] });
  });

  it('gives zero figures to a device without an intervention', async () => {
    events.createQueryBuilder
      .mockReturnValueOnce(builder({ raw: undefined }).qb)
      .mockReturnValueOnce(builder({}).qb);
    parts.createQueryBuilder.mockReturnValue(builder({}).qb);
    expect(await service.indicators(device)).toEqual({
      interventions: 0,
      lastIntervention: null,
      partsReplaced: 0,
      minutesSpent: 0,
      totalCost: 0,
    });
  });

  it('sums each device up for the list, whatever form the date comes in', async () => {
    const { qb } = builder({
      raw: [
        { ownershipId: 'o1', interventions: '2', lastInterventionAt: '2026-11-30' },
        { ownershipId: 'o2', interventions: '1', lastInterventionAt: new Date('2025-03-18T00:00:00.000Z') },
      ],
    });
    events.createQueryBuilder.mockReturnValue(qb);
    expect(await service.summaries(['o1', 'o2', 'o3'])).toEqual({
      o1: { interventions: 2, lastInterventionAt: '2026-11-30' },
      o2: { interventions: 1, lastInterventionAt: '2025-03-18' },
    });
    expect(await service.summaries([])).toEqual({});
    expect(events.createQueryBuilder).toHaveBeenCalledTimes(1);
  });

  describe('a repair journey', () => {
    const journey = {
      id: 'j1',
      journeyDate: '2026-12-01T18:30:00.000Z',
      issues: ['no_power', 'screen_cracked'],
      problem: '  It went dark  ',
    };
    const answered = {
      ...journey,
      outcome: 'Fixed',
      declaredAt: '2026-12-09T08:00:00.000Z',
      solutionTag: 'PartReplacement',
      repairSolution: 'New battery',
    };
    const held = (status: string) => ({ ...device, status });
    const inserted = (call: number) => manager.query.mock.calls[call] as unknown as [string, unknown[]];

    it('writes its issue once tied, and the device it waits on is broken', async () => {
      manager.findOne.mockResolvedValueOnce(held('in_use'));
      expect(await controller.recordJourney({ userId: 42, ownershipId: 'o1', step: 'linked', journey })).toEqual({ entries: 1 });

      expect(manager.findOne).toHaveBeenCalledWith(Ownership, {
        where: { id: 'o1', userId: 42, archivedAt: IsNull() },
      });
      expect(inserted(0)[0]).toMatch(/ON CONFLICT DO NOTHING/);
      expect(inserted(0)[1]).toEqual([
        'o1',
        'issue',
        '2026-12-01',
        'It went dark',
        JSON.stringify({ issues: ['no_power', 'screen_cracked'] }),
        'user_reported',
        42,
        'j1',
      ]);
      expect(manager.update).toHaveBeenCalledWith(Ownership, 'o1', expect.objectContaining({ status: 'broken' }));
      expect(manager.insert).toHaveBeenCalledWith(DeviceEvent, expect.objectContaining({
        type: 'status_changed',
        data: { from: 'in_use', to: 'broken' },
        authorUserId: 42,
      }));
    });

    it('writes both entries of a journey answered before it was tied, and leaves the status', async () => {
      manager.findOne.mockResolvedValueOnce(held('in_use'));
      expect(await service.recordJourney(42, 'o1', 'linked', answered)).toEqual({ entries: 2 });

      expect(inserted(1)[1]).toEqual([
        'o1',
        'repair',
        '2026-12-09',
        'New battery',
        JSON.stringify({ outcome: 'Fixed', solutionTag: 'PartReplacement' }),
        'user_reported',
        42,
        'j1',
      ]);
      expect(manager.update).not.toHaveBeenCalled();
    });

    it('writes its repair once answered, and the broken device is in use again', async () => {
      manager.findOne.mockResolvedValueOnce(held('broken'));
      expect(await service.recordJourney(42, 'o1', 'declared', answered)).toEqual({ entries: 1 });

      // Its issue, written when it was tied or deleted since, is left alone.
      expect(manager.query).toHaveBeenCalledTimes(1);
      expect(inserted(0)[1][1]).toBe('repair');
      expect(manager.insert).toHaveBeenCalledWith(DeviceEvent, expect.objectContaining({
        data: { from: 'broken', to: 'in_use' },
      }));
    });

    it('writes nothing twice, and moves no status for what was already written', async () => {
      manager.findOne.mockResolvedValueOnce(held('broken'));
      manager.query.mockResolvedValueOnce([]);
      expect(await service.recordJourney(42, 'o1', 'declared', answered)).toEqual({ entries: 0 });
      expect(manager.update).not.toHaveBeenCalled();

      manager.findOne.mockResolvedValueOnce(held('in_use'));
      manager.query.mockResolvedValueOnce([]);
      expect(await service.recordJourney(42, 'o1', 'linked', journey)).toEqual({ entries: 0 });
      expect(manager.update).not.toHaveBeenCalled();
    });

    it('never overrides a status changed by hand', async () => {
      manager.findOne.mockResolvedValueOnce(held('in_repair'));
      expect(await service.recordJourney(42, 'o1', 'linked', journey)).toEqual({ entries: 1 });
      manager.findOne.mockResolvedValueOnce(held('in_repair'));
      expect(await service.recordJourney(42, 'o1', 'declared', answered)).toEqual({ entries: 1 });
      expect(manager.update).not.toHaveBeenCalled();
    });

    it('adds no entry for a device that could not be repaired, and none without symptoms', async () => {
      manager.findOne.mockResolvedValueOnce(held('broken'));
      expect(
        await service.recordJourney(42, 'o1', 'declared', { ...answered, outcome: 'EndOfLife' }),
      ).toEqual({ entries: 0 });
      expect(manager.query).not.toHaveBeenCalled();

      manager.findOne.mockResolvedValueOnce(held('broken'));
      await service.recordJourney(42, 'o1', 'linked', { id: 'j2', journeyDate: '2026-12-01', problem: ' ' });
      expect(inserted(0)[1].slice(3, 5)).toEqual([null, null]);
    });

    it('leaves alone a device that left its owner or was archived', async () => {
      manager.findOne.mockResolvedValueOnce(null);
      expect(await service.recordJourney(42, 'o1', 'linked', journey)).toEqual({ entries: 0 });
      expect(manager.query).not.toHaveBeenCalled();
    });
  });
});

describe('OwnershipSubscriber', () => {
  it('starts every device’s history with its registration, by whoever registered it', async () => {
    const dataSource = { subscribers: [] as unknown[] };
    const subscriber = new OwnershipSubscriber(dataSource as never);
    const manager = { insert: jest.fn() };

    expect(dataSource.subscribers).toEqual([subscriber]);
    expect(subscriber.listenTo()).toBe(Ownership);

    await subscriber.afterInsert({ entity: { id: 'o1', userId: 42, registeredByUserId: 7 }, manager } as never);
    await subscriber.afterInsert({ entity: { id: 'o2', userId: 42, registeredByUserId: null }, manager } as never);
    await subscriber.afterInsert({
      entity: { id: 'o3', userId: null, organizationId: ORG, registeredByUserId: 7 },
      manager,
    } as never);

    expect(manager.insert).toHaveBeenNthCalledWith(1, DeviceEvent, {
      ownershipId: 'o1',
      type: 'registered',
      occurredAt: new Date().toISOString().slice(0, 10),
      source: 'system',
      authorUserId: 7,
      authorOrganizationId: null,
    });
    expect(manager.insert.mock.calls[1][1].authorUserId).toBe(42);
    // An organization's device: its registration is the organization's entry.
    expect(manager.insert.mock.calls[2][1]).toMatchObject({ authorUserId: 7, authorOrganizationId: ORG });
  });
});
