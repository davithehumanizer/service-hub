import { Test } from '@nestjs/testing';
import { HttpException, HttpStatus, Logger, StreamableFile } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { RpcException } from '@nestjs/microservices';
import { of, throwError } from 'rxjs';
import { PassportsController } from '../passports.controller';
import { FILE_HEADERS } from '../tracking-attachments.controller';
import { DeviceModelResolver } from 'src/devices/device-model-resolver.service';
import { StorageService } from 'src/storage/storage.service';

const ORG = '0f9c2b4e-1d2a-4c3b-9e8f-7a6b5c4d3e2f';

describe('PassportsController', () => {
  let controller: PassportsController;
  const stored = {
    code: 'RC-7K3F9Q',
    modelId: 877165,
    status: 'ready_for_sale',
    visualCondition: 'good',
    acquiredYear: 2021,
    interventions: 1,
    partsReplaced: 1,
    entries: [
      {
        type: 'repair',
        occurredAt: '2026-12-02',
        description: 'Heating element replaced',
        status: null,
        journey: null,
        parts: [{ name: 'Heating element', condition: 'reused' }],
        source: 'verified',
        verifiedBy: ORG,
        photos: ['a1'],
      },
      {
        type: 'issue',
        occurredAt: '2026-11-30',
        description: 'Does not heat',
        status: null,
        journey: { issues: ['no_heat'], outcome: null, solutionTag: null },
        parts: [],
        source: 'user_reported',
        verifiedBy: null,
        photos: [],
      },
    ],
  };
  const ownership = { send: jest.fn() };
  const users = { send: jest.fn(() => of({ [ORG]: 'Atelier Nord' } as unknown)) };
  const resolver = {
    models: jest.fn(async () => [
      {
        id: 877165,
        brand: 'Moulinex',
        name: 'Subito',
        thumbnail: '',
        categories: [{ id: 1, name: 'Grille-pain', canonicalName: 'Toaster' }],
      },
    ]),
  };
  const storage = { getFile: jest.fn(async () => Buffer.from('jpeg')) };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module = await Test.createTestingModule({
      controllers: [PassportsController],
      providers: [
        { provide: 'OWNERSHIP_SERVICE', useValue: ownership },
        { provide: 'USER_SERVICE', useValue: users },
        { provide: DeviceModelResolver, useValue: resolver },
        { provide: StorageService, useValue: storage },
      ],
    }).compile();
    controller = module.get(PassportsController);
  });

  it('is read without an account', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, PassportsController)).toBeUndefined();
    for (const handler of [controller.get, controller.photo]) {
      expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toBeUndefined();
      expect(Reflect.getMetadata('permissions', handler)).toBeUndefined();
    }
  });

  it('names the model in the reader’s language, and who verified each entry', async () => {
    ownership.send.mockReturnValue(of(stored));

    const passport = await controller.get('rc-7k3f9q', 'fr-BE,fr;q=0.9');

    expect(ownership.send).toHaveBeenCalledWith({ cmd: 'passport_get' }, { code: 'rc-7k3f9q' });
    expect(resolver.models).toHaveBeenCalledWith([877165], 'fr');
    expect(users.send).toHaveBeenCalledWith({ cmd: 'organization_names' }, { ids: [ORG] });
    expect(passport).toMatchObject({
      code: 'RC-7K3F9Q',
      brand: 'Moulinex',
      model: 'Subito',
      category: 'Grille-pain',
      image: null,
      acquiredYear: 2021,
    });
    expect(passport.entries.map((e) => e.verifiedBy)).toEqual(['Atelier Nord', null]);
    // What the owner's repair journey said.
    expect(passport.entries[1].journey).toEqual({ issues: ['no_heat'], outcome: null, solutionTag: null });
    // The model's id and the organization's stay inside.
    expect(JSON.stringify(passport)).not.toContain(ORG);
    expect(passport).not.toHaveProperty('modelId');
  });

  it('logs a view of a public passport, and not of one refused', async () => {
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    ownership.send.mockReturnValue(of(stored));
    await controller.get('rc-7k3f9q');
    expect(log).toHaveBeenCalledWith('Public passport viewed', {
      event: 'tracking_passport_viewed',
      category: 'device_tracking',
      code: 'RC-7K3F9Q',
      deviceStatus: 'ready_for_sale',
      interventions: 1,
    });

    log.mockClear();
    ownership.send.mockReturnValue(
      throwError(() => new RpcException({ message: 'PASSPORT_NOT_FOUND', status: 404 }).getError()),
    );
    await controller.get('SH-AAAAAA').catch(() => undefined);
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it('asks no names when nothing was verified, and shows a model gone from the catalogue as unknown', async () => {
    ownership.send.mockReturnValue(of({ ...stored, modelId: null, entries: [stored.entries[1]] }));
    const passport = await controller.get('RC-7K3F9Q');
    expect(users.send).not.toHaveBeenCalled();
    expect(resolver.models).not.toHaveBeenCalled();
    expect(passport).toMatchObject({ brand: null, model: null, category: null, image: null });
  });

  it('answers 404 alike for a private or unknown passport', async () => {
    ownership.send.mockReturnValue(
      throwError(() => new RpcException({ message: 'PASSPORT_NOT_FOUND', status: 404 }).getError()),
    );
    const failure = await controller.get('SH-AAAAAA').catch((e) => e);
    expect(failure).toBeInstanceOf(HttpException);
    expect(failure.getStatus()).toBe(HttpStatus.NOT_FOUND);
    expect(failure.message).toBe('PASSPORT_NOT_FOUND');
  });

  it('serves a photo as stored, with the headers of a private file, for the site to show', async () => {
    ownership.send.mockReturnValue(of({ storageKey: 'private/tracking/a1.jpg', mimeType: 'image/jpeg' }));
    const res = { set: jest.fn() };

    const file = await controller.photo('RC-7K3F9Q', 'a1', res as never);

    expect(ownership.send).toHaveBeenCalledWith({ cmd: 'passport_photo' }, { code: 'RC-7K3F9Q', id: 'a1' });
    expect(storage.getFile).toHaveBeenCalledWith('private/tracking/a1.jpg');
    expect(res.set).toHaveBeenCalledWith({ ...FILE_HEADERS, 'Cross-Origin-Resource-Policy': 'cross-origin' });
    expect(file).toBeInstanceOf(StreamableFile);
    expect(file.getHeaders()).toMatchObject({ type: 'image/jpeg', disposition: 'inline' });
  });

  it('reads no file for a photo it may not serve', async () => {
    ownership.send.mockReturnValue(throwError(() => ({ message: 'PASSPORT_NOT_FOUND', status: 404 })));
    await expect(controller.photo('RC-7K3F9Q', 'a1', { set: jest.fn() } as never)).rejects.toBeInstanceOf(HttpException);
    expect(storage.getFile).not.toHaveBeenCalled();
  });
});
