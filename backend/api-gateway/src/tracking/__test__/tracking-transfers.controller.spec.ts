import { Test } from '@nestjs/testing';
import { Logger } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { of, throwError } from 'rxjs';
import { ActorResolver } from 'src/organizations/actor';
import { DeviceModelResolver } from 'src/devices/device-model-resolver.service';
import { RoleCacheService } from 'src/roles/role-cache.service';
import { mockAuthService } from 'src/auth/__test__/mocks/auth-service.mock';
import { TrackingTransfersController } from '../tracking-transfers.controller';
import {
  AcceptTransferDto,
  CreateTransferDto,
  TransferRefDto,
  TransfersQueryDto,
} from '../dto/transfer.dto';

describe('TrackingTransfersController', () => {
  let controller: TrackingTransfersController;
  const ownership = { send: jest.fn() };
  const resolver = { models: jest.fn() };
  const user = { user: { id: 42 } };
  const actor = { userId: 42, organizationId: null, organizationCode: null, orgRole: null };
  const atelier = { organizationId: 'org-1', code: 'TST', name: 'Atelier Nord', role: 'manager' };
  let membership: object | null;
  const accounts: Record<number, object> = {
    42: { email: 'me@example.org', profile: { firstName: 'Lou', lastName: 'Martin' } },
    7: { email: 'sam@example.org', profile: { firstName: 'Sam', lastName: null } },
    8: { email: 'noname@example.org', profile: null },
  };
  let emailAnswer: () => unknown;
  const users = {
    send: jest.fn((pattern: { cmd: string }, payload: any) => {
      switch (pattern.cmd) {
        case 'organization_membership':
          return of(membership);
        case 'find_user_by_id':
          return accounts[payload] ? of(accounts[payload]) : throwError(() => new Error('gone'));
        case 'organization_names':
          return of({ 'org-1': 'Atelier Nord' });
        case 'transfer_email':
          return emailAnswer();
      }
      return of(null);
    }),
  };
  const stored = (over: object = {}) => ({
    id: 't1',
    code: 'TST-Z9XWRW',
    modelId: 1,
    nickname: 'Window phone',
    toEmail: 'sam@example.org',
    status: 'pending',
    expiresAt: '2026-12-24T10:00:00.000Z',
    expired: false,
    createdAt: '2026-12-10T10:00:00.000Z',
    from: { userId: 42, organizationId: 'org-1' },
    ...over,
  });
  const model = { id: 1, brand: 'Apple', name: 'iPhone 14' };

  const log = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  const logged = (event: string) =>
    log.mock.calls.find(([, data]) => (data as { event?: string })?.event === event)?.[1];

  beforeEach(async () => {
    jest.clearAllMocks();
    membership = null;
    emailAnswer = () => of({ emailSent: true, link: 'http://front/app/tracking/transfer#tok' });
    resolver.models.mockResolvedValue([model]);
    const module = await Test.createTestingModule({
      controllers: [TrackingTransfersController],
      providers: [
        { provide: 'OWNERSHIP_SERVICE', useValue: ownership },
        { provide: 'USER_SERVICE', useValue: users },
        ActorResolver,
        { provide: DeviceModelResolver, useValue: resolver },
        mockAuthService(),
        { provide: RoleCacheService, useValue: { getGuestRole: jest.fn() } },
      ],
    }).compile();
    controller = module.get(TrackingTransfersController);
  });

  const emailed = () =>
    users.send.mock.calls.find(([p]) => p.cmd === 'transfer_email')?.[1];

  it('offers a device and emails the offer, in the caller’s language', async () => {
    ownership.send.mockReturnValue(of({ transfer: stored(), token: 'tok' }));
    const sent = await controller.create(user, 'TST-Z9XWRW', { email: 'Sam@example.org' }, 'fr-FR,fr;q=0.9');
    expect(ownership.send).toHaveBeenCalledWith(
      { cmd: 'tracking_transfer_create' },
      { code: 'TST-Z9XWRW', actor, toEmail: 'Sam@example.org' },
    );
    expect(emailed()).toEqual({
      token: 'tok',
      toEmail: 'sam@example.org',
      locale: 'fr',
      device: 'Apple iPhone 14',
      code: 'TST-Z9XWRW',
      fromUserId: 42,
      fromOrganizationId: 'org-1',
      sendEmail: true,
    });
    expect(sent).toEqual({
      transfer: expect.objectContaining({ id: 't1', model, nickname: 'Window phone', from: null }),
      emailSent: true,
      link: 'http://front/app/tracking/transfer#tok',
    });
    // The token never comes back but in the link.
    expect(JSON.stringify(sent.transfer)).not.toContain('tok');
  });

  it('keeps the offer when the email cannot be asked for', async () => {
    ownership.send.mockReturnValue(of({ transfer: stored({ modelId: null }), token: 'tok' }));
    emailAnswer = () => throwError(() => new Error('down'));
    const sent = await controller.create(user, 'TST-Z9XWRW', { email: 'sam@example.org' });
    expect(sent).toEqual({
      transfer: expect.objectContaining({ id: 't1', model: null }),
      emailSent: false,
      link: null,
    });
  });

  it('renews a link, emailed or only to copy, and withdraws an offer', async () => {
    ownership.send.mockReturnValue(of({ transfer: stored(), token: 'tok2' }));
    await controller.resend(user, 't1', { sendEmail: false });
    expect(ownership.send).toHaveBeenCalledWith({ cmd: 'tracking_transfer_renew' }, { id: 't1', actor });
    expect(emailed()).toEqual(expect.objectContaining({ token: 'tok2', sendEmail: false }));
    users.send.mockClear();
    await controller.resend(user, 't1', {});
    expect(emailed()).toEqual(expect.objectContaining({ sendEmail: true }));

    ownership.send.mockReturnValue(of({ success: true }));
    expect(await controller.cancel(user, 't1')).toEqual({ success: true });
    expect(ownership.send).toHaveBeenLastCalledWith({ cmd: 'tracking_transfer_cancel' }, { id: 't1', actor });
  });

  it('logs each step of an offer, never an address nor a token', async () => {
    membership = atelier;
    ownership.send.mockReturnValue(of({ transfer: stored(), token: 'tok' }));
    await controller.create(user, 'TST-Z9XWRW', { email: 'sam@example.org' });
    expect(logged('tracking_transfer_offered')).toEqual({
      event: 'tracking_transfer_offered',
      category: 'device_tracking',
      space: 'organization',
      userId: 42,
      organizationCode: 'TST',
      code: 'TST-Z9XWRW',
      emailSent: true,
    });

    ownership.send.mockReturnValue(of({ success: true }));
    await controller.cancel(user, 't1');
    expect(logged('tracking_transfer_cancelled')).toEqual(
      expect.objectContaining({ userId: 42, transferId: 't1' }),
    );

    ownership.send.mockReturnValue(of({ code: 'TST-Z9XWRW', space: 'personal' }));
    await controller.accept(user, { token: 'tok', space: 'personal' });
    expect(logged('tracking_transfer_accepted')).toMatchObject({ space: 'personal', organizationCode: null, code: 'TST-Z9XWRW' });

    ownership.send.mockReturnValue(of({ success: true }));
    await controller.decline(user, { token: 'tok' });
    expect(logged('tracking_transfer_declined')).toMatchObject({ category: 'device_tracking', userId: 42 });

    const everything = JSON.stringify(log.mock.calls);
    expect(everything).not.toContain('@example.org');
    expect(everything).not.toContain('tok"');
  });

  it('lists the offers to the account’s address, with who offers each', async () => {
    ownership.send.mockReturnValue(
      of([
        stored(),
        stored({ id: 't2', from: { userId: 7, organizationId: null } }),
        stored({ id: 't3', from: { userId: 8, organizationId: null } }),
        stored({ id: 't4', from: { userId: 99, organizationId: null } }),
        stored({ id: 't5', from: { userId: 7, organizationId: null } }),
      ]),
    );
    const found = await controller.list(user, { direction: 'incoming' });
    expect(ownership.send).toHaveBeenCalledWith(
      { cmd: 'tracking_transfers_incoming' },
      { email: 'me@example.org' },
    );
    expect(found.map((t) => t.from)).toEqual([
      'Atelier Nord',
      'Sam',
      'noname@example.org',
      null,
      'Sam',
    ]);
  });

  it('lists a space’s offers without naming their sender', async () => {
    ownership.send.mockReturnValue(of([stored()]));
    const found = await controller.list(user, { direction: 'outgoing', space: 'organization' });
    expect(ownership.send).toHaveBeenCalledWith(
      { cmd: 'tracking_transfers_outgoing' },
      { actor, space: 'organization' },
    );
    expect(found[0].from).toBeNull();
    expect(users.send.mock.calls.some(([p]) => p.cmd === 'organization_names')).toBe(false);
  });

  it('shows an offer to its recipient, without the sender’s name for the device', async () => {
    membership = atelier;
    const device = { status: 'ready_for_sale', visualCondition: 'good', interventions: 2, partsReplaced: 1, latest: [] };
    ownership.send.mockReturnValue(of({ forThisAccount: true, transfer: stored(), device }));
    const preview = await controller.lookup(user, { token: 'tok' });
    expect(ownership.send).toHaveBeenCalledWith(
      { cmd: 'tracking_transfer_lookup' },
      { ref: { token: 'tok', id: undefined }, email: 'me@example.org' },
    );
    expect(preview).toEqual({
      forThisAccount: true,
      transfer: expect.objectContaining({ nickname: null, from: 'Atelier Nord', model }),
      device,
      organization: 'Atelier Nord',
    });
  });

  it('tells another account only that the offer is not theirs', async () => {
    ownership.send.mockReturnValue(of({ forThisAccount: false, transfer: stored(), device: null }));
    const preview = await controller.lookup(user, { id: 't1' });
    expect(preview.transfer.from).toBeNull();
    expect(preview.device).toBeNull();
    expect(preview.organization).toBeNull();
  });

  it('accepts into a space and declines, by the account’s address', async () => {
    ownership.send.mockReturnValue(of({ code: 'TST-Z9XWRW', space: 'personal' }));
    expect(await controller.accept(user, { id: 't1', space: 'personal' })).toEqual({
      code: 'TST-Z9XWRW',
      space: 'personal',
    });
    expect(ownership.send).toHaveBeenCalledWith(
      { cmd: 'tracking_transfer_accept' },
      { ref: { token: undefined, id: 't1' }, actor, email: 'me@example.org', space: 'personal' },
    );
    ownership.send.mockReturnValue(of({ success: true }));
    await controller.decline({ user: { id: 404 } }, { token: 'tok' });
    // An account not read has no address: ownership-service then refuses.
    expect(ownership.send).toHaveBeenLastCalledWith(
      { cmd: 'tracking_transfer_decline' },
      { ref: { token: 'tok', id: undefined }, email: '' },
    );
  });

  describe('validates', () => {
    const errors = async (cls: new () => object, body: object) =>
      (await validate(plainToInstance(cls, body))).map((e) => e.property);

    it('an address, a reference, a space and a direction', async () => {
      expect(await errors(CreateTransferDto, { email: 'sam@example.org' })).toEqual([]);
      expect(await errors(CreateTransferDto, { email: 'sam' })).toEqual(['email']);
      expect(await errors(TransferRefDto, { id: 'not-a-uuid' })).toEqual(['id']);
      expect(await errors(TransferRefDto, { token: 'x'.repeat(101) })).toEqual(['token']);
      expect(await errors(AcceptTransferDto, { token: 'tok', space: 'shop' })).toEqual(['space']);
      expect(await errors(TransfersQueryDto, { direction: 'sideways' })).toEqual(['direction']);
      expect(await errors(TransfersQueryDto, { direction: 'incoming' })).toEqual([]);
    });
  });
});
