import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { RpcException } from '@nestjs/microservices';
import { IsNull } from 'typeorm';
import { Ownership } from '../ownership.entity';
import { TrackingDevicesService } from '../tracking-devices.service';
import { TrackingDevicesController } from '../tracking-devices.controller';
import { DeviceEventsService } from '../device-events.service';
import { DeviceTransfer } from '../device-transfer.entity';
import { DeviceTransfersService } from '../device-transfers.service';

/** A query builder that records what it is asked, Brackets included. */
const builder = (result: { items?: unknown[]; total?: number; raw?: unknown[] }) => {
  const calls: { method: string; args: unknown[] }[] = [];
  const qb: Record<string, jest.Mock> = {};
  const chain = (method: string) =>
    jest.fn((...args: unknown[]) => {
      calls.push({ method, args });
      // A Brackets runs its own callback against the builder.
      const brackets = args[0] as { whereFactory?: (q: unknown) => void };
      brackets?.whereFactory?.(qb);
      return qb;
    });
  for (const m of [
    'where',
    'andWhere',
    'orWhere',
    'select',
    'orderBy',
    'addOrderBy',
    'skip',
    'take',
  ]) {
    qb[m] = chain(m);
  }
  qb.getManyAndCount = jest.fn(async () => [result.items ?? [], result.total ?? 0]);
  qb.getRawMany = jest.fn(async () => result.raw ?? []);
  return { qb, calls };
};

const ORG = '0f9c2b4e-1d2a-4c3b-9e8f-7a6b5c4d3e2f';
const person = { userId: 42 };
const member = { userId: 42, organizationId: ORG, organizationCode: 'RC', orgRole: 'member' as const };

describe('TrackingDevicesService', () => {
  const tx = { save: jest.fn(async (d) => d), update: jest.fn() };
  const repo = {
    findOne: jest.fn(),
    create: jest.fn((d) => d),
    save: jest.fn(async (d) => d),
    createQueryBuilder: jest.fn(),
    manager: { transaction: jest.fn(async (work: (m: typeof tx) => unknown) => work(tx)) },
  };
  let service: TrackingDevicesService;
  let controller: TrackingDevicesController;
  const events = {
    summaries: jest.fn(async () => ({})),
    indicators: jest.fn(async () => ({ interventions: 0 })),
  };
  const transfers = { pendingOf: jest.fn(async (): Promise<object | null> => null) };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module = await Test.createTestingModule({
      controllers: [TrackingDevicesController],
      providers: [
        TrackingDevicesService,
        { provide: getRepositoryToken(Ownership), useValue: repo },
        { provide: DeviceEventsService, useValue: events },
        { provide: DeviceTransfersService, useValue: transfers },
      ],
    }).compile();
    service = module.get(TrackingDevicesService);
    controller = module.get(TrackingDevicesController);
  });

  it('registers a device of its own, with a code and in use', async () => {
    const device = await controller.register({
      actor: person,
      device: { modelId: 7, serialNumber: 'F17', acquiredAt: '2023-06-01' as never },
    });
    expect(device).toMatchObject({
      userId: 42,
      organizationId: null,
      registeredByUserId: 42,
      modelId: 7,
      deviceId: null,
      serialNumber: 'F17',
      status: 'in_use',
      acquiredAt: new Date('2023-06-01'),
    });
    expect(device.code).toMatch(/^SH-/);
    expect(device.statusChangedAt).toBeInstanceOf(Date);
  });

  it("registers in the organization's space, received and with its prefix", async () => {
    const device = await controller.register({
      actor: member,
      device: { modelId: 7 },
      space: 'organization',
    });
    expect(device).toMatchObject({
      userId: null,
      organizationId: ORG,
      registeredByUserId: 42,
      status: 'received',
    });
    expect(device.code).toMatch(/^RC-/);
  });

  it('refuses the organization space to someone in none', async () => {
    await expect(
      controller.register({ actor: person, device: { modelId: 7 }, space: 'organization' }),
    ).rejects.toEqual(new RpcException({ message: 'NOT_IN_AN_ORGANIZATION', status: 403 }));
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('leaves a purchase date not given unknown', async () => {
    const device = await service.register(person, { modelId: 7 });
    expect(device.acquiredAt).toBeNull();
  });

  it('lists the holder’s devices only, archived ones aside, a page at a time', async () => {
    const { qb, calls } = builder({ items: [{ id: 'a' }, { id: 'b' }], total: 31 });
    repo.createQueryBuilder.mockReturnValue(qb);
    events.summaries.mockResolvedValueOnce({
      a: { interventions: 2, lastInterventionAt: '2024-03-18' },
    } as never);

    const page = await controller.list({ actor: person, page: 2, limit: 10 });

    expect(events.summaries).toHaveBeenCalledWith(['a', 'b']);
    expect(page).toEqual({
      items: [
        { id: 'a', interventions: 2, lastInterventionAt: '2024-03-18' },
        { id: 'b', interventions: 0, lastInterventionAt: null },
      ],
      total: 31,
      exactCode: null,
    });
    expect(calls).toContainEqual({ method: 'where', args: ['o.userId = :userId', { userId: 42 }] });
    expect(calls).toContainEqual({ method: 'andWhere', args: ['o.archivedAt IS NULL'] });
    expect(calls).toContainEqual({ method: 'skip', args: [10] });
    expect(calls).toContainEqual({ method: 'take', args: [10] });
  });

  it("lists the organization's devices, not the member's own", async () => {
    const { qb, calls } = builder({});
    repo.createQueryBuilder.mockReturnValue(qb);
    await service.list({ actor: member, space: 'organization' });
    expect(calls).toContainEqual({
      method: 'where',
      args: ['o.organizationId = :organizationId', { organizationId: ORG }],
    });
    expect(calls.some((c) => c.args[0] === 'o.userId = :userId')).toBe(false);
  });

  it('searches the code, the name, the serial number and the models matched', async () => {
    const { qb, calls } = builder({});
    repo.createQueryBuilder.mockReturnValue(qb);
    repo.findOne.mockResolvedValue(null);

    await service.list({ actor: person, q: '50%_off', qModelIds: [3, 4], status: 'broken', active: true });

    const where = calls.map((c) => c.args[0]);
    expect(where).toEqual(
      expect.arrayContaining([
        'o.status = :status',
        'o.status NOT IN (:...inactive)',
        'o.code ILIKE :like',
        'o.nickname ILIKE :like',
        'o.serialNumber ILIKE :like',
        'o.modelId IN (:...qModelIds)',
      ]),
    );
    // LIKE's wildcards are searched for as typed.
    const like = calls.find((c) => (c.args[1] as { like?: string })?.like);
    expect((like!.args[1] as { like: string }).like).toBe('%50\\%\\_off%');
  });

  it('gives the device a whole code names, typed any way, in either space', async () => {
    const { qb } = builder({});
    repo.createQueryBuilder.mockReturnValue(qb);
    repo.findOne.mockResolvedValue({ code: 'RC-7K3F9Q' });

    const page = await service.list({ actor: member, q: 'rc7k3f9q' });

    expect(repo.findOne).toHaveBeenCalledWith({
      where: [
        { code: 'RC-7K3F9Q', userId: 42, archivedAt: IsNull() },
        { code: 'RC-7K3F9Q', organizationId: ORG, archivedAt: IsNull() },
      ],
    });
    expect(page.exactCode).toBe('RC-7K3F9Q');
  });

  it('lists nothing for a brand the holder has no device of', async () => {
    const page = await service.list({ actor: person, modelIds: [], active: false });
    expect(page).toEqual({ items: [], total: 0, exactCode: null });
    expect(repo.createQueryBuilder).not.toHaveBeenCalled();
  });

  it('filters the inactive ones and a brand', async () => {
    const { qb, calls } = builder({});
    repo.createQueryBuilder.mockReturnValue(qb);
    await service.list({ actor: person, modelIds: [5], active: false });
    expect(calls).toContainEqual({
      method: 'andWhere',
      args: ['o.status IN (:...inactive)', { inactive: ['left', 'recycled'] }],
    });
    expect(calls).toContainEqual({
      method: 'andWhere',
      args: ['o.modelId IN (:...modelIds)', { modelIds: [5] }],
    });
  });

  it('gives the models of a space’s devices', async () => {
    const { qb, calls } = builder({ raw: [{ modelId: '7' }, { modelId: 9 }] });
    repo.createQueryBuilder.mockReturnValue(qb);
    expect(await controller.modelIds({ actor: member, space: 'organization' })).toEqual([7, 9]);
    expect(calls).toContainEqual({
      method: 'where',
      args: ['o.organizationId = :organizationId', { organizationId: ORG }],
    });
  });

  it('reads nothing without a holder, which TypeORM would leave out', async () => {
    await expect(controller.list({ actor: null as never })).rejects.toBeInstanceOf(RpcException);
    await expect(service.modelIds({ userId: Number('abc') })).rejects.toThrow('belongs to a user');
    await expect(service.get('SH-7K3F9Q', undefined as never)).rejects.toThrow('belongs to a user');
    expect(repo.createQueryBuilder).not.toHaveBeenCalled();
    expect(repo.findOne).not.toHaveBeenCalled();
  });

  it('gives a device with its overview figures and its pending offer', async () => {
    repo.findOne.mockResolvedValue({ id: 'a', code: 'SH-7K3F9Q' });
    const offer = { id: 't1', toEmail: 'sam@example.org', expiresAt: new Date(), expired: false };
    transfers.pendingOf.mockResolvedValueOnce(offer);
    expect(await controller.get({ code: 'SH-7K3F9Q', actor: person })).toEqual({
      id: 'a',
      code: 'SH-7K3F9Q',
      indicators: { interventions: 0 },
      transfer: offer,
    });
    expect(events.indicators).toHaveBeenCalledWith({ id: 'a', code: 'SH-7K3F9Q' });
    expect(transfers.pendingOf).toHaveBeenCalledWith('a');
  });

  it("does not find another holder's device, nor an archived one, nor a non-code", async () => {
    repo.findOne.mockResolvedValue(null);
    await expect(controller.get({ code: 'sh-7k3f9q', actor: { userId: 7 } })).rejects.toEqual(
      new RpcException({ message: 'Device sh-7k3f9q not found', status: 404 }),
    );
    expect(repo.findOne).toHaveBeenCalledWith({
      where: [{ code: 'SH-7K3F9Q', userId: 7, archivedAt: IsNull() }],
    });

    repo.findOne.mockClear();
    await expect(service.get('../etc', { userId: 7 })).rejects.toThrow('not found');
    expect(repo.findOne).not.toHaveBeenCalled();
  });

  it('changes only what is given, never the code', async () => {
    repo.findOne.mockResolvedValue({ code: 'SH-7K3F9Q', nickname: 'Old', serialNumber: 'A' });
    const updated = await controller.update({
      code: 'SH-7K3F9Q',
      actor: person,
      changes: { serialNumber: null, nickname: undefined, acquiredAt: '2024-01-01' as never },
    });
    expect(updated).toMatchObject({
      code: 'SH-7K3F9Q',
      nickname: 'Old',
      serialNumber: null,
      acquiredAt: new Date('2024-01-01'),
    });
  });

  it('clears a purchase date', async () => {
    repo.findOne.mockResolvedValue({ code: 'SH-7K3F9Q', acquiredAt: new Date('2024-01-01') });
    const updated = await controller.update({
      code: 'SH-7K3F9Q',
      actor: person,
      changes: { acquiredAt: null },
    });
    expect(updated.acquiredAt).toBeNull();
  });

  it('archives rather than deletes, withdrawing an offer still pending', async () => {
    repo.findOne.mockResolvedValue({ id: 'o1', code: 'SH-7K3F9Q', archivedAt: null });
    expect(await controller.archive({ code: 'SH-7K3F9Q', actor: person })).toEqual({ success: true });
    expect(tx.save.mock.calls[0][0].archivedAt).toBeInstanceOf(Date);
    expect(tx.update).toHaveBeenCalledWith(
      DeviceTransfer,
      { ownershipId: 'o1', status: 'pending' },
      { status: 'cancelled', resolvedAt: expect.any(Date) },
    );
  });
});
