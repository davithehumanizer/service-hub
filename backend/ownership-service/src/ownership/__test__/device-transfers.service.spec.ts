import { createHash } from 'crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  NotFoundException,
} from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { IsNull } from 'typeorm';
import { DeviceTransfersService } from '../device-transfers.service';
import { DeviceTransfersController } from '../device-transfers.controller';
import { DeviceTransfer } from '../device-transfer.entity';
import { DeviceEvent } from '../device-event.entity';
import { Ownership } from '../ownership.entity';

const ORG = '0f9c2b4e-1d2a-4c3b-9e8f-7a6b5c4d3e2f';
const person = { userId: 42 };
const member = { userId: 7, organizationId: ORG, organizationCode: 'RC', orgRole: 'member' as const };
const hashOf = (token: string) => createHash('sha256').update(token).digest('hex');
const inDays = (days: number) => new Date(Date.now() + days * 86_400_000);

describe('DeviceTransfersService', () => {
  const orgDevice = {
    id: 'o2',
    code: 'RC-7K3F9Q',
    modelId: 12,
    deviceId: null,
    nickname: 'Shop laptop',
    userId: null,
    organizationId: ORG,
    status: 'ready_for_sale',
    visualCondition: 'good',
    passportPublic: true,
    archivedAt: null,
  } as unknown as Ownership;
  const pending = (over: Partial<DeviceTransfer> = {}) =>
    ({
      id: 't1',
      ownershipId: 'o2',
      fromUserId: null,
      fromOrganizationId: ORG,
      toEmail: 'sam@example.org',
      status: 'pending',
      expiresAt: inDays(3),
      createdAt: new Date('2026-12-09T10:00:00Z'),
      ...over,
    }) as DeviceTransfer;

  /** The transaction's manager: a transfer row, then its device. */
  const tx = {
    findOne: jest.fn(async (entity: unknown, _options?: object): Promise<object | null> =>
      entity === DeviceTransfer ? pending() : orgDevice,
    ),
    create: jest.fn((_entity: unknown, row: object) => ({ ...row })),
    save: jest.fn(async (row: object) => ({ id: 't9', createdAt: new Date(), ...row })),
    update: jest.fn(),
    insert: jest.fn(),
  };
  const transfers = {
    findOne: jest.fn(async (_options?: object): Promise<DeviceTransfer | null> => null),
    find: jest.fn(async (_options?: object): Promise<DeviceTransfer[]> => []),
    update: jest.fn(),
    manager: tx,
  };
  const dataSource = { transaction: jest.fn(async (work: (m: typeof tx) => unknown) => work(tx)) };
  const devices = { get: jest.fn(async (): Promise<Ownership> => orgDevice) };
  const events = {
    indicators: jest.fn(async () => ({ interventions: 3, partsReplaced: 1 })),
    preview: jest.fn(async () => [{ type: 'repair', occurredAt: '2026-12-01', description: 'Hinge' }]),
  };
  let service: DeviceTransfersService;
  let controller: DeviceTransfersController;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new DeviceTransfersService(
      transfers as never,
      dataSource as never,
      devices as never,
      events as never,
    );
    controller = new DeviceTransfersController(service);
  });

  it('offers a device it reaches for 14 days, keeping only the hash of the token', async () => {
    const { transfer, token } = await controller.create({
      code: 'RC-7K3F9Q',
      actor: member,
      toEmail: ' Sam@Example.org ',
    });

    expect(devices.get).toHaveBeenCalledWith('RC-7K3F9Q', member);
    const row = tx.save.mock.calls[0][0] as DeviceTransfer;
    expect(row).toMatchObject({
      ownershipId: 'o2',
      fromUserId: null,
      fromOrganizationId: ORG,
      toEmail: 'sam@example.org',
      status: 'pending',
      createdByUserId: 7,
      tokenHash: hashOf(token),
    });
    expect(token.length).toBeGreaterThan(40);
    const days = (row.expiresAt.getTime() - Date.now()) / 86_400_000;
    expect(Math.round(days)).toBe(14);
    expect(transfer).toMatchObject({ code: 'RC-7K3F9Q', toEmail: 'sam@example.org', expired: false });
    expect(transfer).not.toHaveProperty('tokenHash');
  });

  it('refuses a second offer while one is pending, and lets an expired one give way', async () => {
    transfers.findOne.mockResolvedValueOnce(pending());
    await expect(service.create('RC-7K3F9Q', member, 'a@b.c')).rejects.toBeInstanceOf(
      ConflictException,
    );

    transfers.findOne.mockResolvedValueOnce(pending({ expiresAt: inDays(-1) }));
    await service.create('RC-7K3F9Q', member, 'a@b.c');
    expect(tx.update).toHaveBeenCalledWith(DeviceTransfer, 't1', {
      status: 'cancelled',
      resolvedAt: expect.any(Date),
    });

    await expect(service.create('RC-7K3F9Q', member, '  ')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('renews or cancels only a pending offer of a device the actor holds', async () => {
    await expect(service.cancel('t1', person)).rejects.toBeInstanceOf(NotFoundException);
    expect(transfers.findOne.mock.calls[0][0]).toMatchObject({
      where: [{ id: 't1', status: 'pending', ownership: { userId: 42, archivedAt: IsNull() } }],
    });

    transfers.findOne.mockResolvedValueOnce({ ...pending(), ownership: orgDevice } as DeviceTransfer);
    const { token } = await service.renew('t1', member);
    expect(transfers.update).toHaveBeenCalledWith('t1', {
      tokenHash: hashOf(token),
      expiresAt: expect.any(Date),
    });

    transfers.findOne.mockResolvedValueOnce({ ...pending(), ownership: orgDevice } as DeviceTransfer);
    expect(await service.cancel('t1', member)).toEqual({ success: true });
    expect(transfers.update).toHaveBeenLastCalledWith('t1', {
      status: 'cancelled',
      resolvedAt: expect.any(Date),
    });
  });

  it("lists a space's offers, expired ones included, and an address's valid ones without the sender's name for the device", async () => {
    transfers.find.mockResolvedValueOnce([
      { ...pending({ expiresAt: inDays(-1) }), ownership: orgDevice } as DeviceTransfer,
    ]);
    const [sent] = await service.outgoing(member, 'organization');
    expect(sent).toMatchObject({ expired: true, nickname: 'Shop laptop' });
    expect(transfers.find.mock.calls[0][0]).toMatchObject({
      where: { status: 'pending', ownership: { organizationId: ORG, archivedAt: IsNull() } },
    });

    transfers.find.mockResolvedValueOnce([{ ...pending(), ownership: orgDevice } as DeviceTransfer]);
    const [offered] = await service.incoming('Sam@Example.org');
    expect(offered).toMatchObject({ code: 'RC-7K3F9Q', nickname: null });
    expect(transfers.find.mock.calls[1][0]).toMatchObject({
      where: { toEmail: 'sam@example.org', status: 'pending' },
    });
    expect(await service.incoming('')).toEqual([]);
  });

  it('shows the device and a glimpse of its history to the account invited, and nothing to another', async () => {
    const preview = await controller.lookup({ ref: { token: 'tok' }, email: 'sam@example.org' });
    expect(tx.findOne.mock.calls[0][1]).toEqual({ where: { tokenHash: hashOf('tok') } });
    expect(preview).toMatchObject({
      forThisAccount: true,
      device: { status: 'ready_for_sale', interventions: 3, partsReplaced: 1, latest: [{ description: 'Hinge' }] },
    });
    expect(preview.transfer).not.toHaveProperty('nickname');

    const other = await service.lookup({ token: 'tok' }, 'lea@example.org');
    expect(other).toMatchObject({ forThisAccount: false, device: null });
  });

  it('finds an offer by its id only for the address it was sent to', async () => {
    await service.lookup({ id: 't1' }, 'Sam@example.org');
    expect(tx.findOne.mock.calls[0][1]).toEqual({ where: { id: 't1', toEmail: 'sam@example.org' } });

    tx.findOne.mockResolvedValueOnce(null);
    await expect(service.lookup({ id: 't1' }, 'lea@example.org')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(service.lookup({}, 'sam@example.org')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('moves the device into a personal space: in use, passport closed, nickname dropped, the transfer in its history', async () => {
    const done = await controller.accept({ ref: { token: 'tok' }, actor: person, email: 'sam@example.org' });

    expect(done).toEqual({ code: 'RC-7K3F9Q', space: 'personal' });
    expect(tx.findOne.mock.calls[0][1]).toMatchObject({ lock: { mode: 'pessimistic_write' } });
    expect(tx.update).toHaveBeenCalledWith(Ownership, 'o2', {
      userId: 42,
      organizationId: null,
      status: 'in_use',
      statusChangedAt: expect.any(Date),
      passportPublic: false,
      nickname: null,
    });
    expect(tx.insert).toHaveBeenCalledWith(DeviceEvent, expect.objectContaining({
      ownershipId: 'o2',
      type: 'transferred',
      source: 'system',
      authorUserId: 42,
      authorOrganizationId: null,
      data: {
        from: { organizationId: ORG },
        to: { userId: 42 },
        status: { from: 'ready_for_sale', to: 'in_use' },
      },
    }));
    expect(tx.update).toHaveBeenCalledWith(DeviceTransfer, 't1', {
      status: 'accepted',
      acceptedByUserId: 42,
      acceptedIntoOrganizationId: null,
      resolvedAt: expect.any(Date),
    });
  });

  it("moves it into the recipient's organization as received", async () => {
    const personal = { ...orgDevice, userId: 42, organizationId: null };
    tx.findOne.mockImplementation(async (entity: unknown) =>
      entity === DeviceTransfer ? pending({ fromUserId: 42, fromOrganizationId: null }) : personal,
    );
    await service.accept({ id: 't1' }, { ...member, userId: 42 }, 'sam@example.org', 'organization');
    expect(tx.update).toHaveBeenCalledWith(Ownership, 'o2', expect.objectContaining({
      userId: null,
      organizationId: ORG,
      status: 'received',
    }));
    expect(tx.insert.mock.calls[0][1]).toMatchObject({
      authorOrganizationId: ORG,
      data: { from: { userId: 42 }, to: { organizationId: ORG } },
    });
    tx.findOne.mockImplementation(async (entity: unknown) =>
      entity === DeviceTransfer ? pending() : orgDevice,
    );
  });

  it('refuses another account, a closed or expired offer, a device gone, and its own holder', async () => {
    await expect(service.accept({ token: 'tok' }, person, 'lea@example.org')).rejects.toBeInstanceOf(
      ForbiddenException,
    );

    tx.findOne.mockResolvedValueOnce(pending({ status: 'declined' }));
    await expect(service.accept({ token: 'tok' }, person, 'sam@example.org')).rejects.toBeInstanceOf(
      GoneException,
    );

    tx.findOne.mockResolvedValueOnce(pending({ expiresAt: inDays(-1) }));
    await expect(service.decline({ token: 'tok' }, 'sam@example.org')).rejects.toBeInstanceOf(
      GoneException,
    );

    tx.findOne
      .mockResolvedValueOnce(pending())
      .mockResolvedValueOnce({ ...orgDevice, archivedAt: new Date() });
    await expect(service.accept({ token: 'tok' }, person, 'sam@example.org')).rejects.toBeInstanceOf(
      GoneException,
    );

    await expect(
      service.accept({ token: 'tok' }, member, 'sam@example.org', 'organization'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.insert).not.toHaveBeenCalled();
  });

  it('declines an offer for this account', async () => {
    expect(await controller.decline({ ref: { token: 'tok' }, email: 'sam@example.org' })).toEqual({
      success: true,
    });
    expect(tx.update).toHaveBeenCalledWith(DeviceTransfer, 't1', {
      status: 'declined',
      resolvedAt: expect.any(Date),
    });
  });

  it("gives a device's pending offer, or nothing", async () => {
    transfers.findOne.mockResolvedValueOnce(pending());
    expect(await service.pendingOf('o2')).toEqual({
      id: 't1',
      toEmail: 'sam@example.org',
      expiresAt: expect.any(Date),
      expired: false,
    });
    expect(transfers.findOne).toHaveBeenCalledWith({ where: { ownershipId: 'o2', status: 'pending' } });
    expect(await service.pendingOf('o3')).toBeNull();
  });

  it('passes each command on, and a failure with its status', async () => {
    transfers.findOne.mockResolvedValueOnce({ ...pending(), ownership: orgDevice } as DeviceTransfer);
    await controller.renew({ id: 't1', actor: member });
    await controller.outgoing({ actor: person });
    await controller.incoming({ email: 'sam@example.org' });
    const failure = await controller.cancel({ id: 'tX', actor: person }).catch((e) => e);
    expect(failure).toBeInstanceOf(RpcException);
    expect((failure as RpcException).getError()).toEqual({
      message: 'Transfer tX not found',
      status: 404,
    });
  });
});
