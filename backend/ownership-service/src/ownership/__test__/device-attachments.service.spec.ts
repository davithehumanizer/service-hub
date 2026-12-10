import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { In, IsNull } from 'typeorm';
import { DeviceAttachmentsService } from '../device-attachments.service';
import { DeviceAttachmentsController } from '../device-attachments.controller';
import { Ownership } from '../ownership.entity';

const ORG = '0f9c2b4e-1d2a-4c3b-9e8f-7a6b5c4d3e2f';
const person = { userId: 42 };
const member = (userId: number, orgRole: 'manager' | 'member' = 'member') => ({
  userId,
  organizationId: ORG,
  organizationCode: 'RC',
  orgRole,
});

describe('DeviceAttachmentsService', () => {
  const device = { id: 'o1', code: 'SH-7K3F9Q', userId: 42, organizationId: null } as Ownership;
  const orgDevice = { id: 'o2', code: 'RC-7K3F9Q', userId: null, organizationId: ORG } as Ownership;
  const created = new Date('2026-12-03T10:00:00.000Z');
  const attachments = {
    create: jest.fn((d: object) => ({ ...d })),
    save: jest.fn(async (rows: object[]) => rows.map((r, i) => ({ id: `a${i}`, createdAt: created, ...r }))),
    count: jest.fn(async () => 0),
    find: jest.fn(async (): Promise<object[]> => []),
    findOne: jest.fn(async (_options: object): Promise<object | null> => null),
    delete: jest.fn(),
  };
  const events = { findOne: jest.fn(async (): Promise<object | null> => null) };
  const devices = { get: jest.fn(async (): Promise<Ownership> => device) };
  const pdf = { storageKey: 'private/tracking/x.pdf', mimeType: 'application/pdf', originalName: 'invoice.pdf', sizeBytes: 1200 };
  const photo = { storageKey: 'private/tracking/y.jpg', mimeType: 'image/jpeg', originalName: 'front.jpg', sizeBytes: 3400 };
  let service: DeviceAttachmentsService;
  let controller: DeviceAttachmentsController;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new DeviceAttachmentsService(attachments as never, events as never, devices as never);
    controller = new DeviceAttachmentsController(service);
  });

  it('records the files of a device, its kind drawn from the type', async () => {
    const added = await controller.add({ code: 'SH-7K3F9Q', actor: person, files: [pdf, photo] });

    expect(devices.get).toHaveBeenCalledWith('SH-7K3F9Q', person);
    expect(attachments.create.mock.calls.map(([d]) => d)).toEqual([
      expect.objectContaining({ ownershipId: 'o1', eventId: null, kind: 'document', uploadedByUserId: 42, authorOrganizationId: null }),
      expect.objectContaining({ kind: 'photo', storageKey: 'private/tracking/y.jpg' }),
    ]);
    // The key stays here: the browser asks for an attachment by its id.
    expect(added[0]).not.toHaveProperty('storageKey');
    expect(added[0]).toMatchObject({ id: 'a0', kind: 'document', originalName: 'invoice.pdf', deletable: true });
  });

  it("records a member's files in the organization's name", async () => {
    devices.get.mockResolvedValueOnce(orgDevice);
    const [added] = await service.add('RC-7K3F9Q', member(7), null, [pdf]);
    expect(attachments.create.mock.calls[0][0]).toMatchObject({ uploadedByUserId: 7, authorOrganizationId: ORG });
    expect(added.deletable).toBe(true);
  });

  it('refuses a type the gateway should not have let through, and no file at all', async () => {
    await expect(
      service.add('SH-7K3F9Q', person, null, [{ ...pdf, mimeType: 'text/html' }]),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.add('SH-7K3F9Q', person, null, [])).rejects.toBeInstanceOf(BadRequestException);
    expect(attachments.save).not.toHaveBeenCalled();
  });

  it('keeps a long file name to 255 characters', async () => {
    await service.add('SH-7K3F9Q', person, null, [{ ...pdf, originalName: 'a'.repeat(300) }]);
    expect(attachments.create.mock.calls[0][0]).toMatchObject({ originalName: 'a'.repeat(255) });
  });

  it('adds to its author’s event of this device, ten files at most', async () => {
    events.findOne.mockResolvedValue({ id: 'e1', type: 'repair', authorUserId: 42 });
    attachments.count.mockResolvedValue(9);

    await service.add('SH-7K3F9Q', person, 'e1', [pdf]);
    expect(events.findOne).toHaveBeenCalledWith({ where: { id: 'e1', ownershipId: 'o1' } });
    expect(attachments.create.mock.calls[0][0]).toMatchObject({ eventId: 'e1' });

    await expect(service.add('SH-7K3F9Q', person, 'e1', [pdf, photo])).rejects.toThrow('10 attachments at most');
    attachments.count.mockResolvedValue(0);
  });

  it('refuses another device’s event, another author’s, and a system one', async () => {
    events.findOne.mockResolvedValueOnce(null);
    await expect(service.add('SH-7K3F9Q', person, 'e9', [pdf])).rejects.toBeInstanceOf(NotFoundException);

    events.findOne.mockResolvedValueOnce({ id: 'e1', type: 'repair', authorUserId: 7 });
    await expect(service.add('SH-7K3F9Q', person, 'e1', [pdf])).rejects.toBeInstanceOf(ForbiddenException);

    events.findOne.mockResolvedValueOnce({ id: 'e2', type: 'registered', authorUserId: 42 });
    await expect(service.add('SH-7K3F9Q', person, 'e2', [pdf])).rejects.toBeInstanceOf(ForbiddenException);
    expect(attachments.save).not.toHaveBeenCalled();
  });

  it("lets a manager add to a member's event of the organization", async () => {
    devices.get.mockResolvedValue(orgDevice);
    events.findOne.mockResolvedValue({ id: 'e1', type: 'repair', authorUserId: 7, authorOrganizationId: ORG });

    await expect(service.add('RC-7K3F9Q', member(8), 'e1', [pdf])).rejects.toThrow('or a manager');
    await service.add('RC-7K3F9Q', member(9, 'manager'), 'e1', [pdf]);
    expect(attachments.save).toHaveBeenCalledTimes(1);
    devices.get.mockReset();
    devices.get.mockResolvedValue(device);
  });

  it('lists a device’s attachments, latest first, each with its event', async () => {
    attachments.find.mockResolvedValueOnce([
      { id: 'a2', eventId: 'e1', kind: 'photo', uploadedByUserId: 7, event: { type: 'repair', occurredAt: '2026-11-30', description: 'Screen', notes: 'x' } },
      { id: 'a1', eventId: null, kind: 'document', uploadedByUserId: 42, event: null },
    ]);

    const list = await controller.list({ code: 'SH-7K3F9Q', actor: person });

    expect(attachments.find).toHaveBeenCalledWith(
      expect.objectContaining({ where: { ownershipId: 'o1' }, order: { createdAt: 'DESC', id: 'DESC' } }),
    );
    expect(list.map((a) => [a.id, a.deletable, a.event])).toEqual([
      ['a2', false, { type: 'repair', occurredAt: '2026-11-30', description: 'Screen' }],
      ['a1', true, null],
    ]);
  });

  it('groups the timeline’s by event, and reads nothing for no event', async () => {
    expect(await service.ofEvents([], person)).toEqual({});
    expect(attachments.find).not.toHaveBeenCalled();

    attachments.find.mockResolvedValueOnce([
      { id: 'a1', eventId: 'e1', uploadedByUserId: 42, ownership: device },
      { id: 'a2', eventId: 'e2', uploadedByUserId: 7, ownership: device },
      { id: 'a3', eventId: 'e1', uploadedByUserId: 42, ownership: device },
    ]);
    const byEvent = await service.ofEvents(['e1', 'e2'], person);

    expect(attachments.find).toHaveBeenCalledWith(
      expect.objectContaining({ where: { eventId: In(['e1', 'e2']) }, relations: { ownership: true } }),
    );
    expect(Object.fromEntries(Object.entries(byEvent).map(([k, v]) => [k, v.map((a) => [a.id, a.deletable])]))).toEqual({
      e1: [['a1', true], ['a3', true]],
      e2: [['a2', false]],
    });
  });

  it("keeps another space's PDFs from the device's new holder, not its photos", async () => {
    devices.get.mockResolvedValueOnce(orgDevice);
    const before = { uploadedByUserId: 42, authorOrganizationId: null, createdAt: created };
    attachments.find.mockResolvedValueOnce([
      { id: 'p1', kind: 'document', ...before },
      { id: 'p2', kind: 'photo', ...before },
      { id: 'p3', kind: 'document', uploadedByUserId: 7, authorOrganizationId: ORG, createdAt: created },
    ]);
    const listed = await service.list('RC-7K3F9Q', member(7));
    expect(listed.map((a) => a.id)).toEqual(['p2', 'p3']);

    attachments.find.mockResolvedValueOnce([
      { id: 'p1', eventId: 'e1', kind: 'document', ownership: orgDevice, ...before },
      { id: 'p2', eventId: 'e1', kind: 'photo', ownership: orgDevice, ...before },
    ]);
    const byEvent = await service.ofEvents(['e1'], member(7));
    expect(byEvent.e1.map((a) => a.id)).toEqual(['p2']);

    attachments.findOne.mockResolvedValueOnce({ id: 'p1', kind: 'document', ownership: orgDevice, storageKey: 'k', ...before });
    await expect(service.file('p1', member(7))).rejects.toBeInstanceOf(NotFoundException);
  });

  it('reads the keys of an event’s files', async () => {
    attachments.find.mockResolvedValueOnce([{ id: 'a1', storageKey: 'private/tracking/x.pdf' }]);
    expect(await service.keysOfEvent('e1')).toEqual(['private/tracking/x.pdf']);
  });

  it('gives the gateway a file of a device the user reaches, and nothing else', async () => {
    attachments.findOne.mockResolvedValueOnce({ id: 'a1', ...pdf, uploadedByUserId: 7, ownership: device });
    expect(await controller.file({ id: 'a1', actor: person })).toEqual({
      storageKey: 'private/tracking/x.pdf',
      mimeType: 'application/pdf',
      originalName: 'invoice.pdf',
    });
    expect(attachments.findOne.mock.calls[0][0]).toEqual({
      where: [{ id: 'a1', ownership: { userId: 42, archivedAt: IsNull() } }],
      relations: { ownership: true },
    });

    await expect(controller.file({ id: 'a9', actor: member(7) })).rejects.toEqual(
      new RpcException({ message: 'Attachment a9 not found', status: 404 }),
    );
    expect(attachments.findOne.mock.calls[1][0]).toMatchObject({
      where: [
        { id: 'a9', ownership: { userId: 7 } },
        { id: 'a9', ownership: { organizationId: ORG } },
      ],
    });
  });

  it('removes only what one added, and gives back its key', async () => {
    attachments.findOne.mockResolvedValueOnce({ id: 'a1', ...pdf, uploadedByUserId: 7, ownership: device });
    await expect(service.remove('a1', person)).rejects.toBeInstanceOf(ForbiddenException);
    expect(attachments.delete).not.toHaveBeenCalled();

    attachments.findOne.mockResolvedValueOnce({ id: 'a1', ...pdf, uploadedByUserId: 42, ownership: device });
    expect(await controller.remove({ id: 'a1', actor: person })).toEqual({ storageKey: 'private/tracking/x.pdf' });
    expect(attachments.delete).toHaveBeenCalledWith('a1');
  });

  it("lets a manager remove a member's file of the organization", async () => {
    const theirs = { id: 'a1', ...pdf, uploadedByUserId: 7, authorOrganizationId: ORG, ownership: orgDevice };
    attachments.findOne.mockResolvedValue(theirs);
    await expect(service.remove('a1', member(8))).rejects.toBeInstanceOf(ForbiddenException);
    expect(await service.remove('a1', member(9, 'manager'))).toEqual({ storageKey: 'private/tracking/x.pdf' });
    attachments.findOne.mockReset();
    attachments.findOne.mockResolvedValue(null);
  });
});
