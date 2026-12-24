import { Test } from '@nestjs/testing';
import { HttpStatus, StreamableFile } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { of, throwError } from 'rxjs';
import { ActorResolver } from 'src/organizations/actor';
import {
  ATTACHMENTS_FOLDER,
  dispositionOf,
  nameOf,
  TrackingAttachmentsController,
} from '../tracking-attachments.controller';
import { AddAttachmentsDto } from '../dto/device-event.dto';
import { RoleCacheService } from 'src/roles/role-cache.service';
import { mockAuthService } from 'src/auth/__test__/mocks/auth-service.mock';
import { StorageService } from 'src/storage/storage.service';
import { DeletedFilesService } from 'src/ownership/deleted-files.service';
import { isPrivateUploadPath } from 'src/storage/private-uploads';
import { attachmentsUploadOptions } from 'src/common/upload.constraints';

const fileOf = (originalname: string, mimetype = 'application/pdf') =>
  ({ originalname, mimetype, size: 7, buffer: Buffer.from('invoice') }) as Express.Multer.File;

describe('TrackingAttachmentsController', () => {
  let controller: TrackingAttachmentsController;
  const ownership = { send: jest.fn() };
  // Someone in no organization: user-management answers null.
  const users = { send: jest.fn(() => of(null as unknown)) };
  const actor = { userId: 42, organizationId: null, organizationCode: null, orgRole: null };
  const files = { delete: jest.fn(async () => ({ filesLeft: 0 })) };
  const storage = {
    uploadFile: jest.fn(async (_buffer: Buffer, o: { folder: string; filename: string }) => ({
      key: `${o.folder}/${o.filename}`,
      url: `http://localhost/api/uploads/${o.folder}/${o.filename}`,
      size: 7,
    })),
    deleteFile: jest.fn(),
    getFile: jest.fn(async () => Buffer.from('invoice')),
  };
  const user = { user: { id: 42 } };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module = await Test.createTestingModule({
      controllers: [TrackingAttachmentsController],
      providers: [
        { provide: 'OWNERSHIP_SERVICE', useValue: ownership },
        ActorResolver,
        { provide: 'USER_SERVICE', useValue: users },
        { provide: StorageService, useValue: storage },
        { provide: DeletedFilesService, useValue: files },
        mockAuthService(),
        { provide: RoleCacheService, useValue: { getGuestRole: jest.fn() } },
      ],
    }).compile();
    controller = module.get(TrackingAttachmentsController);
  });

  it('stores the files where /api/uploads does not serve, and records their keys', async () => {
    ownership.send.mockReturnValue(of([{ id: 'a1' }, { id: 'a2' }]));

    const added = await controller.add(
      user,
      'SH-7K3F9Q',
      // As multer gives it.
      [fileOf(Buffer.from('facture-été.pdf').toString('latin1')), fileOf('front.jpg', 'image/jpeg')],
      { eventId: 'c1d2e3f4-0000-4000-8000-000000000001' },
    );

    expect(added).toEqual([{ id: 'a1' }, { id: 'a2' }]);
    const keys = storage.uploadFile.mock.calls.map(([, o]) => `${o.folder}/${o.filename}`);
    expect(storage.uploadFile.mock.calls.map(([, o]) => o.folder)).toEqual([ATTACHMENTS_FOLDER, ATTACHMENTS_FOLDER]);
    expect(keys[0]).toMatch(/^private\/tracking\/[0-9a-f-]{36}\.pdf$/);
    expect(keys[1]).toMatch(/\.jpg$/);
    for (const key of keys) expect(isPrivateUploadPath(`/${key}`)).toBe(true);
    const [pattern, payload] = ownership.send.mock.calls[0];
    expect(pattern).toEqual({ cmd: 'tracking_add_attachments' });
    expect(payload).toMatchObject({ code: 'SH-7K3F9Q', actor, eventId: 'c1d2e3f4-0000-4000-8000-000000000001' });
    expect(payload.files[0]).toEqual({ storageKey: keys[0], mimeType: 'application/pdf', originalName: 'facture-été.pdf', sizeBytes: 7 });
    // Only the key: the public URL uploadFile returns would not open.
    expect(JSON.stringify(payload)).not.toContain('http');
    expect(storage.deleteFile).not.toHaveBeenCalled();
  });

  it('attaches to the device itself without an event', async () => {
    ownership.send.mockReturnValue(of([]));
    await controller.add(user, 'SH-7K3F9Q', [fileOf('a.pdf')], {});
    expect(ownership.send.mock.calls[0][1].eventId).toBeNull();
  });

  it('keeps none of the files the service refuses', async () => {
    ownership.send.mockReturnValue(throwError(() => ({ message: 'An event has 10 attachments at most', status: 400 })));

    await expect(
      controller.add(user, 'SH-7K3F9Q', [fileOf('a.pdf'), fileOf('b.pdf')], {}),
    ).rejects.toMatchObject({ status: HttpStatus.BAD_REQUEST });

    const keys = storage.uploadFile.mock.calls.map(([, o]) => `${o.folder}/${o.filename}`);
    expect(storage.deleteFile.mock.calls.map(([k]) => k)).toEqual(keys);
  });

  it('keeps none of the files written when one fails to be', async () => {
    storage.uploadFile.mockImplementationOnce(async (_b, o) => ({ key: `${o.folder}/${o.filename}`, url: '', size: 1 }));
    storage.uploadFile.mockRejectedValueOnce(new Error('disk full'));

    await expect(controller.add(user, 'SH-7K3F9Q', [fileOf('a.pdf'), fileOf('b.pdf')], {})).rejects.toThrow('disk full');
    expect(storage.deleteFile).toHaveBeenCalledTimes(1);
    expect(ownership.send).not.toHaveBeenCalled();
  });

  it('refuses no file, and a guest before writing anything', async () => {
    await expect(controller.add(user, 'SH-7K3F9Q', [], {})).rejects.toMatchObject({ status: HttpStatus.BAD_REQUEST });
    await expect(
      Promise.resolve().then(() => controller.add({ user: undefined }, 'SH-7K3F9Q', [fileOf('a.pdf')], {})),
    ).rejects.toMatchObject({ status: HttpStatus.FORBIDDEN });
    expect(storage.uploadFile).not.toHaveBeenCalled();
  });

  it('lists a device’s attachments, the OAuth2 user by its sub', async () => {
    ownership.send.mockReturnValue(of([]));
    await controller.list({ user: { sub: '42' } }, 'SH-7K3F9Q');
    expect(ownership.send).toHaveBeenCalledWith({ cmd: 'tracking_attachments' }, { code: 'SH-7K3F9Q', actor });
  });

  it('serves a file only once the service found it, with its stored type and no sniffing', async () => {
    ownership.send.mockReturnValue(
      of({ storageKey: 'private/tracking/x.pdf', mimeType: 'application/pdf', originalName: 'facture été.pdf' }),
    );
    const res = { set: jest.fn() };

    const file = await controller.file(user, 'c1d2e3f4-0000-4000-8000-000000000001', res as never);

    expect(ownership.send).toHaveBeenCalledWith(
      { cmd: 'tracking_attachment_file' },
      { id: 'c1d2e3f4-0000-4000-8000-000000000001', actor },
    );
    expect(storage.getFile).toHaveBeenCalledWith('private/tracking/x.pdf');
    expect(file).toBeInstanceOf(StreamableFile);
    expect(file.getHeaders()).toMatchObject({
      type: 'application/pdf',
      length: 7,
      disposition: `inline; filename="facture _t_.pdf"; filename*=UTF-8''facture%20%C3%A9t%C3%A9.pdf`,
    });
    expect(res.set).toHaveBeenCalledWith(
      expect.objectContaining({
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'",
        'Cache-Control': 'private, no-store',
      }),
    );
  });

  it('reads no file the service did not find', async () => {
    ownership.send.mockReturnValue(throwError(() => ({ message: 'Attachment a9 not found', status: 404 })));
    await expect(controller.file(user, 'a9', { set: jest.fn() } as never)).rejects.toMatchObject({
      status: HttpStatus.NOT_FOUND,
    });
    expect(storage.getFile).not.toHaveBeenCalled();
  });

  it('removes an attachment and its file', async () => {
    ownership.send.mockReturnValue(of({ storageKey: 'private/tracking/x.pdf' }));
    expect(await controller.remove(user, 'a1')).toEqual({ success: true });
    expect(ownership.send).toHaveBeenCalledWith({ cmd: 'tracking_delete_attachment' }, { id: 'a1', actor });
    expect(files.delete).toHaveBeenCalledWith(['private/tracking/x.pdf']);
  });

  it('keeps the file of an attachment it may not remove', async () => {
    ownership.send.mockReturnValue(throwError(() => ({ message: 'Only who added an attachment may remove it', status: 403 })));
    await expect(controller.remove(user, 'a1')).rejects.toMatchObject({ status: HttpStatus.FORBIDDEN });
    expect(files.delete).not.toHaveBeenCalled();
  });

  it('reads a UTF-8 file name multer took for Latin-1', () => {
    const sent = Buffer.from('facture-été.pdf', 'utf8').toString('latin1');
    expect(nameOf(fileOf(sent))).toBe('facture-été.pdf');
    expect(nameOf(fileOf('invoice.pdf'))).toBe('invoice.pdf');
    // Already read right, or a real Latin-1 name: kept.
    expect(nameOf(fileOf('facture-été.pdf'))).toBe('facture-été.pdf');
    expect(nameOf(fileOf('写真.jpg'))).toBe('写真.jpg');
  });

  it('never lets a file name break out of its header', () => {
    expect(dispositionOf('a"b\\c\r\n(1)*.pdf')).toBe(
      `inline; filename="a_b_c__(1)*.pdf"; filename*=UTF-8''a%22b%5Cc%0D%0A%281%29%2A.pdf`,
    );
  });

  it('takes images and PDFs only', () => {
    const filter = (mimetype: string) =>
      new Promise<boolean>((resolve) =>
        attachmentsUploadOptions.fileFilter!({} as never, { mimetype } as never, (error, accepted) =>
          resolve(!error && accepted),
        ),
      );
    return Promise.all([
      expect(filter('application/pdf')).resolves.toBe(true),
      expect(filter('image/webp')).resolves.toBe(true),
      expect(filter('text/html')).resolves.toBe(false),
      expect(filter('image/svg+xml')).resolves.toBe(false),
    ]);
  });

  it('takes an event id, or none', async () => {
    const errors = async (body: object) => validate(plainToInstance(AddAttachmentsDto, body));
    expect(await errors({})).toHaveLength(0);
    expect(await errors({ eventId: 'c1d2e3f4-0000-4000-8000-000000000001' })).toHaveLength(0);
    expect(await errors({ eventId: 'e1' })).toHaveLength(1);
  });
});
