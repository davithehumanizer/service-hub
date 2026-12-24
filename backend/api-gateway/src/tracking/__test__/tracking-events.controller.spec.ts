import { Test } from '@nestjs/testing';
import { HttpStatus, Logger } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { of, throwError } from 'rxjs';
import { ActorResolver } from 'src/organizations/actor';
import { TrackingEventsController } from '../tracking-events.controller';
import { TrackingDevicesController } from '../tracking-devices.controller';
import { DeviceModelResolver } from 'src/devices/device-model-resolver.service';
import { RoleCacheService } from 'src/roles/role-cache.service';
import { mockAuthService } from 'src/auth/__test__/mocks/auth-service.mock';
import { DeletedFilesService } from 'src/ownership/deleted-files.service';
import { ErasureJournal } from 'src/retention/erasure-journal';
import {
  ChangeStatusDto,
  CreateDeviceEventDto,
  TimelineQueryDto,
  UpdateDeviceEventDto,
} from '../dto/device-event.dto';

describe('TrackingEventsController', () => {
  let controller: TrackingEventsController;
  let devices: TrackingDevicesController;
  const ownership = { send: jest.fn() };
  // Someone in no organization: user-management answers null.
  const users = { send: jest.fn((_pattern?: { cmd: string }) => of(null as unknown)) };
  const actor = { userId: 42, organizationId: null, organizationCode: null, orgRole: null };
  const files = { delete: jest.fn(async () => ({ filesLeft: 0 })) };
  const resolver = { resolve: jest.fn(), models: jest.fn(), variants: jest.fn() };
  const user = { user: { id: 42 } };

  const log = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  const logged = (event: string) =>
    log.mock.calls.find(([, data]) => (data as { event?: string })?.event === event)?.[1];

  beforeEach(async () => {
    jest.clearAllMocks();
    resolver.models.mockResolvedValue([{ id: 1, brand: 'Apple', name: 'iPhone 14' }]);
    resolver.variants.mockResolvedValue([]);
    const module = await Test.createTestingModule({
      controllers: [TrackingEventsController, TrackingDevicesController],
      providers: [
        { provide: 'OWNERSHIP_SERVICE', useValue: ownership },
        ActorResolver,
        { provide: 'USER_SERVICE', useValue: users },
        { provide: 'DEVICES_SERVICE', useValue: { send: jest.fn() } },
        { provide: DeletedFilesService, useValue: files },
        { provide: ErasureJournal, useValue: { record: jest.fn() } },
        { provide: DeviceModelResolver, useValue: resolver },
        mockAuthService(),
        { provide: RoleCacheService, useValue: { getGuestRole: jest.fn() } },
      ],
    }).compile();
    controller = module.get(TrackingEventsController);
    devices = module.get(TrackingDevicesController);
  });

  it('adds an event to the signed-in user’s device', async () => {
    ownership.send.mockReturnValue(of({ id: 'e1' }));
    const body = { type: 'repair', occurredAt: '2026-11-30', status: 'in_use' };
    expect(await controller.add(user, 'SH-7K3F9Q', body)).toEqual({ id: 'e1' });
    expect(ownership.send).toHaveBeenCalledWith(
      { cmd: 'tracking_add_event' },
      { code: 'SH-7K3F9Q', actor, event: body },
    );
  });

  it('logs an intervention by its type and parts, never its text nor its cost', async () => {
    ownership.send.mockReturnValue(of({ id: 'e1', type: 'repair', source: 'verified' }));
    await controller.add(user, 'rc-7k3f9q', {
      type: 'repair',
      occurredAt: '2026-11-30',
      description: 'Screen replaced',
      cost: 89,
      parts: [
        { name: 'Screen', condition: 'reused' },
        { name: 'Battery', condition: 'refurbished' },
        { name: 'Glue', condition: 'new' },
        { name: 'Screws' },
      ],
    });
    expect(logged('tracking_event_added')).toEqual({
      event: 'tracking_event_added',
      category: 'device_tracking',
      space: 'organization',
      userId: 42,
      // Not a member here: the actor carries no code.
      organizationCode: null,
      eventType: 'repair',
      parts: 4,
      partsReused: 2,
    });
    // No status asked: the device is not read, and no change is logged.
    expect(ownership.send).toHaveBeenCalledTimes(1);
    expect(logged('tracking_status_changed')).toBeUndefined();
  });

  it('logs the change of status an intervention brings, not the same status again', async () => {
    const answer = (status: string) =>
      ownership.send.mockImplementation(({ cmd }) =>
        of(cmd === 'tracking_get_device' ? { code: 'SH-7K3F9Q', status } : { id: 'e1', type: 'repair', source: 'user_reported' }),
      );
    answer('broken');
    await controller.add(user, 'sh7k3f9q', { type: 'repair', occurredAt: '2026-11-30', status: 'in_use' });
    expect(logged('tracking_status_changed')).toMatchObject({
      space: 'personal',
      code: 'SH-7K3F9Q',
      fromStatus: 'broken',
      toStatus: 'in_use',
    });

    log.mockClear();
    answer('in_use');
    await controller.add(user, 'SH-7K3F9Q', { type: 'maintenance', occurredAt: '2026-11-30', status: 'in_use' });
    expect(logged('tracking_event_added')).toMatchObject({ eventType: 'repair' });
    expect(logged('tracking_status_changed')).toBeUndefined();
  });

  it('reads the history with its filters, the OAuth2 user by its sub', async () => {
    ownership.send.mockReturnValue(of({ items: [], nextOffset: null }));
    await controller.timeline({ user: { sub: '42' } }, 'SH-7K3F9Q', { type: 'repair', offset: 20 });
    expect(ownership.send).toHaveBeenCalledWith(
      { cmd: 'tracking_timeline' },
      { code: 'SH-7K3F9Q', actor, query: { type: 'repair', source: undefined, offset: 20 } },
    );
  });

  it("names a transfer's holders as the reader may see them", async () => {
    const transfer = (from: object, to: object) => ({
      type: 'transferred',
      data: { from, to, status: { from: 'ready_for_sale', to: 'in_use' } },
    });
    ownership.send.mockReturnValue(
      of({
        items: [
          transfer({ organizationId: 'org-1' }, { userId: 42 }),
          transfer({ userId: 7 }, { organizationId: 'org-2' }),
          { type: 'repair', data: null },
        ],
        nextOffset: null,
      }),
    );
    users.send.mockImplementation((pattern) =>
      of(pattern?.cmd === 'organization_names' ? { 'org-1': 'Atelier Nord' } : null),
    );
    const page = await controller.timeline(user, 'SH-7K3F9Q', {});
    expect(page.items.map((e) => e.data)).toEqual([
      {
        from: { kind: 'organization', name: 'Atelier Nord' },
        to: { kind: 'you' },
        status: { from: 'ready_for_sale', to: 'in_use' },
      },
      {
        from: { kind: 'person' },
        to: { kind: 'organization', name: null },
        status: { from: 'ready_for_sale', to: 'in_use' },
      },
      null,
    ]);
    expect(users.send).toHaveBeenCalledWith(
      { cmd: 'organization_names' },
      { ids: ['org-1', 'org-2'] },
    );
    users.send.mockImplementation(() => of(null));
  });

  it('changes and deletes an event', async () => {
    ownership.send.mockReturnValue(of({ success: true }));
    await controller.update(user, 'c1d2e3f4-0000-4000-8000-000000000001', { notes: null });
    expect(ownership.send).toHaveBeenLastCalledWith(
      { cmd: 'tracking_update_event' },
      { id: 'c1d2e3f4-0000-4000-8000-000000000001', actor, changes: { notes: null } },
    );
    expect(await controller.remove(user, 'c1d2e3f4-0000-4000-8000-000000000001')).toEqual({ success: true });
    expect(files.delete).toHaveBeenCalledWith([]);
  });

  it('deletes the files of an event it deletes', async () => {
    ownership.send.mockReturnValue(of({ success: true, storageKeys: ['private/tracking/a.pdf', 'private/tracking/b.jpg'] }));
    expect(await controller.remove(user, 'e1')).toEqual({ success: true });
    expect(files.delete).toHaveBeenLastCalledWith(['private/tracking/a.pdf', 'private/tracking/b.jpg']);
  });

  it('answers another author’s event as forbidden, and a missing one as not found', async () => {
    ownership.send.mockReturnValueOnce(throwError(() => ({ message: 'Only its author may change an event', status: 403 })));
    await expect(controller.remove(user, 'e1')).rejects.toMatchObject({ status: HttpStatus.FORBIDDEN });
    ownership.send.mockReturnValueOnce(throwError(() => ({ message: 'Event e1 not found' })));
    await expect(controller.remove(user, 'e1')).rejects.toMatchObject({ status: HttpStatus.NOT_FOUND });
  });

  it('refuses a request without a user', async () => {
    const timeline = Promise.resolve().then(() => controller.timeline({ user: undefined }, 'SH-7K3F9Q', {}));
    await expect(timeline).rejects.toMatchObject({
      status: HttpStatus.FORBIDDEN,
    });
    expect(ownership.send).not.toHaveBeenCalled();
  });

  it('changes a device’s status and gives it back with its model', async () => {
    ownership.send.mockReturnValue(of({ code: 'SH-7K3F9Q', modelId: 1, deviceId: null, status: 'broken', userId: 42 }));
    const device = await devices.changeStatus(user, 'SH-7K3F9Q', { status: 'broken' }, 'fr');
    expect(ownership.send).toHaveBeenCalledWith(
      { cmd: 'tracking_change_status' },
      { code: 'SH-7K3F9Q', actor, status: 'broken' },
    );
    expect(device).toMatchObject({ status: 'broken', model: { brand: 'Apple' } });
    expect(device).not.toHaveProperty('userId');
    // Already broken: nothing changed, nothing logged.
    expect(logged('tracking_status_changed')).toBeUndefined();
  });

  it('logs a change of status, from and to', async () => {
    ownership.send.mockImplementation(({ cmd }) =>
      of({ code: 'SH-7K3F9Q', modelId: 1, deviceId: null, status: cmd === 'tracking_get_device' ? 'broken' : 'repaired' }),
    );
    await devices.changeStatus(user, 'SH-7K3F9Q', { status: 'repaired' });
    expect(logged('tracking_status_changed')).toMatchObject({
      space: 'personal',
      code: 'SH-7K3F9Q',
      fromStatus: 'broken',
      toStatus: 'repaired',
    });
  });

  describe('DTOs', () => {
    const errors = async (cls: any, body: object) =>
      (await validate(plainToInstance(cls, body), { whitelist: true })).map((e) => e.property);

    it('takes an intervention, never a system entry nor a source', async () => {
      expect(await errors(CreateDeviceEventDto, { type: 'repair', occurredAt: '2026-11-30' })).toEqual([]);
      expect(await errors(CreateDeviceEventDto, { type: 'registered', occurredAt: '2026-11-30' })).toEqual(['type']);
      // The source is deduced: sent, it is stripped, not trusted.
      const sent = plainToInstance(CreateDeviceEventDto, { type: 'repair', occurredAt: '2026-11-30', source: 'verified' });
      await validate(sent, { whitelist: true });
      expect(sent).not.toHaveProperty('source');
    });

    it('takes a day, not a time nor an impossible date', async () => {
      for (const occurredAt of ['2026-11-30T10:00:00Z', '2026-02-30', '30/11/2026']) {
        expect(await errors(CreateDeviceEventDto, { type: 'repair', occurredAt })).toEqual(['occurredAt']);
      }
    });

    it('bounds the cost, the duration and the parts', async () => {
      const base = { type: 'repair', occurredAt: '2026-11-30' };
      expect(await errors(CreateDeviceEventDto, { ...base, cost: 12.345 })).toEqual(['cost']);
      expect(await errors(CreateDeviceEventDto, { ...base, cost: -1 })).toEqual(['cost']);
      expect(await errors(CreateDeviceEventDto, { ...base, durationMinutes: 0 })).toEqual(['durationMinutes']);
      expect(await errors(CreateDeviceEventDto, { ...base, durationMinutes: 1.5 })).toEqual(['durationMinutes']);
      expect(await errors(CreateDeviceEventDto, { ...base, parts: [{ name: ' ' }] })).toEqual(['parts']);
      expect(await errors(CreateDeviceEventDto, { ...base, parts: [{ name: 'Screen', condition: 'used' }] })).toEqual([
        'parts',
      ]);
      const many = Array.from({ length: 21 }, () => ({ name: 'Screw' }));
      expect(await errors(CreateDeviceEventDto, { ...base, parts: many })).toEqual(['parts']);
    });

    it('lets null clear an optional field on a change, not the type nor the date', async () => {
      expect(await errors(UpdateDeviceEventDto, { description: null, cost: null, durationMinutes: null })).toEqual([]);
      expect(await errors(UpdateDeviceEventDto, { type: null, occurredAt: null })).toEqual(['type', 'occurredAt']);
      expect(await errors(UpdateDeviceEventDto, {})).toEqual([]);
    });

    it('checks the status and the filters', async () => {
      expect(await errors(ChangeStatusDto, { status: 'in_repair' })).toEqual([]);
      expect(await errors(ChangeStatusDto, { status: 'lost' })).toEqual(['status']);
      expect(await errors(TimelineQueryDto, { type: 'status_changed', source: 'system', offset: '20' })).toEqual([]);
      expect(plainToInstance(TimelineQueryDto, { offset: '20' }).offset).toBe(20);
      expect(await errors(TimelineQueryDto, { offset: '-1', source: 'nobody' })).toEqual(['source', 'offset']);
    });
  });
});
