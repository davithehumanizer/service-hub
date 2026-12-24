import { Test, TestingModule } from '@nestjs/testing';
import { HttpStatus, Logger } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { of, throwError } from 'rxjs';
import { ActorResolver } from 'src/organizations/actor';
import { TrackingDevicesController } from '../tracking-devices.controller';
import { DeviceModelResolver } from 'src/devices/device-model-resolver.service';
import { RoleCacheService } from 'src/roles/role-cache.service';
import { DeletedFilesService } from 'src/ownership/deleted-files.service';
import { ErasureJournal } from 'src/retention/erasure-journal';
import { mockAuthService } from 'src/auth/__test__/mocks/auth-service.mock';
import {
  RegisterTrackedDeviceDto,
  TrackedDevicesQueryDto,
  UpdateTrackedDeviceDto,
} from '../dto/tracked-device.dto';

describe('TrackingDevicesController', () => {
  let controller: TrackingDevicesController;
  const ownership = { send: jest.fn() };
  // Someone in no organization: user-management answers null.
  const users = { send: jest.fn(() => of(null as unknown)) };
  const actor = { userId: 42, organizationId: null, organizationCode: null, orgRole: null };
  const devices = { send: jest.fn() };
  const files = { delete: jest.fn(async () => ({ filesLeft: 0 })) };
  const journal = { record: jest.fn() };
  const resolver = { resolve: jest.fn(), models: jest.fn(), variants: jest.fn() };
  const user = { user: { id: 42 } };
  const iphone = { id: 1, brand: 'Apple', name: 'iPhone 14' };
  const galaxy = { id: 2, brand: 'Samsung', name: 'Galaxy S23' };
  const stored = {
    id: 'u1',
    code: 'SH-7K3F9Q',
    userId: 42,
    organizationId: null,
    archivedAt: null,
    modelId: 1,
    deviceId: 7,
    nickname: null,
    serialNumber: 'F17',
    status: 'in_use',
  };

  const log = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  const logged = (event: string) =>
    log.mock.calls.find(([, data]) => (data as { event?: string })?.event === event)?.[1];

  beforeEach(async () => {
    jest.clearAllMocks();
    resolver.models.mockResolvedValue([iphone, galaxy]);
    resolver.variants.mockResolvedValue([{ device_id: 7 }]);
    const module: TestingModule = await Test.createTestingModule({
      controllers: [TrackingDevicesController],
      providers: [
        { provide: 'OWNERSHIP_SERVICE', useValue: ownership },
        ActorResolver,
        { provide: 'USER_SERVICE', useValue: users },
        { provide: 'DEVICES_SERVICE', useValue: devices },
        { provide: DeviceModelResolver, useValue: resolver },
        { provide: DeletedFilesService, useValue: files },
        { provide: ErasureJournal, useValue: journal },
        mockAuthService(),
        { provide: RoleCacheService, useValue: { getGuestRole: jest.fn() } },
      ],
    }).compile();
    controller = module.get(TrackingDevicesController);
  });

  it('registers a device under the model its variant names', async () => {
    resolver.resolve.mockResolvedValue({ modelId: 1, deviceId: 7 });
    resolver.models.mockResolvedValue([iphone]);
    ownership.send.mockReturnValue(of(stored));

    const device = await controller.register(user, { deviceId: 7, serialNumber: 'F17' }, 'fr');

    expect(ownership.send).toHaveBeenCalledWith(
      { cmd: 'tracking_register_device' },
      { actor, device: { deviceId: 7, serialNumber: 'F17', modelId: 1 } },
    );
    expect(device).toMatchObject({ code: 'SH-7K3F9Q', model: iphone, variant: { device_id: 7 } });
    // What is the holder's own business stays out of the answer.
    expect(device).not.toHaveProperty('userId');
    expect(device).not.toHaveProperty('archivedAt');
  });

  it('adds a device typed in by hand to the catalogue first', async () => {
    devices.send.mockReturnValue(of({ created: true, model: { id: 9 } }));
    resolver.resolve.mockResolvedValue({ modelId: 9, deviceId: null });
    ownership.send.mockReturnValue(of({ ...stored, modelId: 9, deviceId: null }));

    await controller.register(
      { user: { id: 42, role: { name: 'user' } } } as never,
      { typed: { brand: 'Fairphone', name: 'Fairphone 5', categoryId: 3 } },
    );

    expect(devices.send).toHaveBeenCalledWith(
      { cmd: 'create_device_model' },
      {
        model: { brand: 'Fairphone', name: 'Fairphone 5', categories: [3] },
        author: { created_by: 42, is_demo: false },
      },
    );
    expect(resolver.resolve).toHaveBeenCalledWith({ modelId: 9 });
    // The typed device is not stored as such.
    expect(ownership.send.mock.calls[0][1].device).not.toHaveProperty('typed');
  });

  it('matches the search on the brands and names of the user’s own models', async () => {
    ownership.send.mockImplementation(({ cmd }) =>
      of(cmd === 'tracking_device_model_ids' ? [1, 2] : { items: [stored], total: 1, exactCode: null }),
    );

    const page = await controller.list(user, { q: ' iphone ', brand: 'Apple', page: 1, limit: 10 }, 'fr');

    expect(resolver.models).toHaveBeenCalledWith([1, 2], 'fr');
    expect(ownership.send).toHaveBeenLastCalledWith(
      { cmd: 'tracking_list_devices' },
      {
        actor,
        q: 'iphone',
        qModelIds: [1],
        modelIds: [1],
        status: undefined,
        active: undefined,
        page: 1,
        limit: 10,
      },
    );
    expect(page).toMatchObject({ total: 1, page: 1, limit: 10, brands: ['Apple', 'Samsung'], exactCode: null });
    expect(page.items[0].model).toEqual(iphone);
  });

  it('sends no model filter when nothing is searched', async () => {
    ownership.send.mockImplementation(({ cmd }) =>
      of(cmd === 'tracking_device_model_ids' ? [] : { items: [], total: 0, exactCode: null }),
    );
    resolver.models.mockResolvedValue([]);
    await controller.list(user, {});
    expect(ownership.send.mock.calls[1][1]).toMatchObject({ q: undefined, qModelIds: undefined, modelIds: undefined, page: 1, limit: 25 });
  });

  it('answers a device that is not the user’s as not found', async () => {
    ownership.send.mockReturnValue(throwError(() => ({ message: 'Device SH-0 not found', status: 404 })));
    await expect(controller.get(user, 'SH-0')).rejects.toMatchObject({ status: HttpStatus.NOT_FOUND });
  });

  it('drops the variant of the former model on a change of model', async () => {
    ownership.send.mockImplementation(({ cmd }) => of(cmd === 'tracking_get_device' ? stored : { ...stored, modelId: 2, deviceId: null }));
    resolver.resolve.mockResolvedValue({ modelId: 2, deviceId: null });

    await controller.update(user, 'SH-7K3F9Q', { modelId: 2 });

    expect(ownership.send).toHaveBeenLastCalledWith(
      { cmd: 'tracking_update_device' },
      { code: 'SH-7K3F9Q', actor, changes: { modelId: 2, deviceId: null } },
    );
  });

  it('checks a new variant against the device’s model', async () => {
    ownership.send.mockImplementation(({ cmd }) => of(cmd === 'tracking_get_device' ? stored : stored));
    resolver.resolve.mockResolvedValue({ modelId: 1, deviceId: 8 });
    await controller.update(user, 'SH-7K3F9Q', { deviceId: 8 });
    expect(resolver.resolve).toHaveBeenCalledWith({ modelId: 1, deviceId: 8 });
  });

  it('logs a registration, from the catalogue or typed in, and nothing the holder wrote', async () => {
    resolver.resolve.mockResolvedValue({ modelId: 1, deviceId: 7 });
    resolver.models.mockResolvedValue([{ ...iphone, categories: [{ canonicalName: 'Mobile', name: 'Mobile' }] }]);
    ownership.send.mockReturnValue(of({ ...stored, nickname: 'Window phone' }));

    await controller.register(user, { deviceId: 7, nickname: 'Window phone' } as RegisterTrackedDeviceDto);

    expect(logged('tracking_device_registered')).toEqual({
      event: 'tracking_device_registered',
      category: 'device_tracking',
      space: 'personal',
      userId: 42,
      organizationCode: null,
      code: 'SH-7K3F9Q',
      modelEntry: 'catalogue',
      modelId: 1,
      brand: 'Apple',
      productCategory: 'Mobile',
    });

    log.mockClear();
    devices.send.mockReturnValue(of({ created: true, model: { id: 9 } }));
    resolver.resolve.mockResolvedValue({ modelId: 9, deviceId: null });
    resolver.models.mockResolvedValue([]);
    ownership.send.mockReturnValue(of({ ...stored, modelId: 9, deviceId: null }));
    await controller.register(user, { typed: { brand: 'Fairphone', name: '5' } });
    expect(logged('tracking_device_registered')).toMatchObject({ modelEntry: 'typed', modelId: 9, brand: null, productCategory: null });
  });

  it('logs a passport opened or closed, not one left as it was', async () => {
    const answer = (before: boolean, after: boolean) =>
      ownership.send.mockImplementation(({ cmd }) =>
        of({ ...stored, passportPublic: cmd === 'tracking_get_device' ? before : after }),
      );
    answer(false, true);
    await controller.update(user, 'sh7k3f9q', { passportPublic: true });
    expect(logged('tracking_passport_published')).toMatchObject({ code: 'SH-7K3F9Q', space: 'personal' });

    answer(true, false);
    await controller.update(user, 'SH-7K3F9Q', { passportPublic: false });
    expect(logged('tracking_passport_unpublished')).toMatchObject({ code: 'SH-7K3F9Q' });

    log.mockClear();
    answer(true, true);
    await controller.update(user, 'SH-7K3F9Q', { passportPublic: true });
    expect(logged('tracking_passport_published')).toBeUndefined();
  });

  it('changes a serial number without reading the device first', async () => {
    ownership.send.mockReturnValue(of(stored));
    await controller.update(user, 'SH-7K3F9Q', { serialNumber: null });
    expect(ownership.send).toHaveBeenCalledTimes(1);
  });

  it('archives', async () => {
    ownership.send.mockReturnValue(of({ success: true }));
    expect(await controller.archive({ user: { sub: '42' } }, 'SH-7K3F9Q')).toEqual({ success: true });
    expect(ownership.send).toHaveBeenCalledWith({ cmd: 'tracking_archive_device' }, { code: 'SH-7K3F9Q', actor });
  });

  it('deletes for good, its files with it', async () => {
    ownership.send.mockReturnValue(of({ id: 'own-1', storageKeys: ['private/tracking/a.pdf', 'private/tracking/b.jpg'] }));
    expect(await controller.deletePermanently({ user: { sub: '42' } }, 'SH-7K3F9Q')).toEqual({ success: true });
    expect(ownership.send).toHaveBeenCalledWith({ cmd: 'tracking_delete_device' }, { code: 'SH-7K3F9Q', actor });
    expect(files.delete).toHaveBeenCalledWith(['private/tracking/a.pdf', 'private/tracking/b.jpg']);
    expect(journal.record).toHaveBeenCalledWith({ device: 'own-1' });
  });

  it("registers and lists in the organization's space of a member", async () => {
    const membership = { organizationId: 'org-1', code: 'RC', name: 'Repair Café', role: 'member' };
    users.send.mockReturnValue(of(membership));
    resolver.resolve.mockResolvedValue({ modelId: 1, deviceId: null });
    ownership.send.mockReturnValue(of({ ...stored, userId: null, organizationId: 'org-1', code: 'RC-7K3F9Q' }));
    const member = { userId: 42, organizationId: 'org-1', organizationCode: 'RC', orgRole: 'member' };

    const device = await controller.register(user, { modelId: 1, space: 'organization' });

    expect(users.send).toHaveBeenCalledWith({ cmd: 'organization_membership' }, { userId: 42 });
    expect(ownership.send).toHaveBeenCalledWith(
      { cmd: 'tracking_register_device' },
      { actor: member, space: 'organization', device: { modelId: 1, deviceId: null } },
    );
    expect(device).toMatchObject({ code: 'RC-7K3F9Q', space: 'organization' });
    expect(device).not.toHaveProperty('organizationId');
    expect(logged('tracking_device_registered')).toMatchObject({ space: 'organization', organizationCode: 'RC' });

    ownership.send.mockReset();
    ownership.send.mockImplementation(({ cmd }) =>
      of(cmd === 'tracking_device_model_ids' ? [1] : { items: [], total: 0, exactCode: null }),
    );
    await controller.list(user, { space: 'organization' });
    expect(ownership.send).toHaveBeenCalledWith(
      { cmd: 'tracking_device_model_ids' },
      { actor: member, space: 'organization' },
    );
    expect(ownership.send.mock.calls[1][1]).toMatchObject({ actor: member, space: 'organization' });
    users.send.mockReturnValue(of(null));
  });

  it('says a personal device is in the personal space', async () => {
    ownership.send.mockReturnValue(of(stored));
    expect((await controller.get(user, 'SH-7K3F9Q')).space).toBe('personal');
  });

  it('refuses a request without a user, an OAuth2 client acting alone', async () => {
    await expect(controller.list({ user: undefined }, {})).rejects.toMatchObject({ status: HttpStatus.FORBIDDEN });
    expect(ownership.send).not.toHaveBeenCalled();
  });

  it('passes an unexpected failure on as a server error', async () => {
    ownership.send.mockReturnValue(throwError(() => ({ message: 'connection reset' })));
    await expect(controller.archive(user, 'SH-7K3F9Q')).rejects.toMatchObject({ status: HttpStatus.INTERNAL_SERVER_ERROR });
  });

  describe('DTOs', () => {
    const errors = async (cls: any, body: object) =>
      (await validate(plainToInstance(cls, body), { whitelist: true })).map((e) => e.property);

    it('refuses a typed device without a name, and a page size not offered', async () => {
      expect(await errors(RegisterTrackedDeviceDto, { typed: { brand: 'Fairphone', name: ' ' } })).toEqual(['typed']);
      expect(await errors(TrackedDevicesQueryDto, { limit: '30' })).toEqual(['limit']);
      expect(await errors(TrackedDevicesQueryDto, { limit: '50', page: '2', active: 'false', status: 'broken' })).toEqual([]);
      expect(await errors(TrackedDevicesQueryDto, { status: 'lost' })).toEqual(['status']);
    });

    it('takes the two spaces only', async () => {
      expect(await errors(TrackedDevicesQueryDto, { space: 'organization' })).toEqual([]);
      expect(await errors(TrackedDevicesQueryDto, { space: 'shop' })).toEqual(['space']);
      expect(await errors(RegisterTrackedDeviceDto, { modelId: 1, space: 'personal' })).toEqual([]);
      expect(await errors(RegisterTrackedDeviceDto, { modelId: 1, space: null })).toEqual(['space']);
    });

    it('reads active as a boolean', () => {
      expect(plainToInstance(TrackedDevicesQueryDto, { active: 'false' }).active).toBe(false);
      expect(plainToInstance(TrackedDevicesQueryDto, { active: 'true' }).active).toBe(true);
      expect(plainToInstance(TrackedDevicesQueryDto, {}).active).toBeUndefined();
    });

    it('lets null clear a serial number or a purchase date, not a condition', async () => {
      expect(await errors(UpdateTrackedDeviceDto, { serialNumber: null, acquiredAt: null })).toEqual([]);
      expect(await errors(UpdateTrackedDeviceDto, { visualCondition: null })).toEqual(['visualCondition']);
    });

    it('turns a passport public or private, never to null', async () => {
      expect(await errors(UpdateTrackedDeviceDto, { passportPublic: true })).toEqual([]);
      expect(await errors(UpdateTrackedDeviceDto, { passportPublic: false })).toEqual([]);
      expect(await errors(UpdateTrackedDeviceDto, { passportPublic: null })).toEqual(['passportPublic']);
      expect(await errors(UpdateTrackedDeviceDto, { passportPublic: 'yes' })).toEqual(['passportPublic']);
    });
  });
});
