import { NotFoundException } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { In, IsNull, Not } from 'typeorm';
import {
  PASSPORT_ENTRIES,
  PASSPORT_NOT_FOUND,
  PassportsService,
} from '../passports.service';
import { PassportsController } from '../passports.controller';
import { Ownership } from '../ownership.entity';

const ORG = '0f9c2b4e-1d2a-4c3b-9e8f-7a6b5c4d3e2f';

describe('PassportsService', () => {
  const device = {
    id: 'o1',
    code: 'RC-7K3F9Q',
    userId: null,
    organizationId: ORG,
    modelId: 877165,
    deviceId: 724390,
    nickname: "Léa's toaster",
    serialNumber: 'F17ZK4XYN72J',
    status: 'ready_for_sale',
    visualCondition: 'good',
    usageIntensity: 'moderate',
    acquiredAt: new Date('2021-06-01T00:00:00.000Z'),
    registeredByUserId: 7,
    passportPublic: true,
    archivedAt: null,
  } as unknown as Ownership;
  const repair = {
    id: 'e2',
    type: 'repair',
    occurredAt: '2026-12-02',
    description: 'Heating element replaced',
    notes: 'Customer was rude',
    cost: 35,
    durationMinutes: 45,
    data: null,
    source: 'verified',
    authorUserId: 7,
    authorOrganizationId: ORG,
  };
  const status = {
    id: 'e3',
    type: 'status_changed',
    occurredAt: '2026-12-03',
    description: null,
    data: { from: 'in_repair', to: 'ready_for_sale' },
    source: 'system',
    authorUserId: 7,
    authorOrganizationId: ORG,
  };
  // Written by its former owner's repair journey.
  const declared = {
    id: 'e1',
    type: 'issue',
    occurredAt: '2026-11-30',
    description: 'Does not heat',
    notes: 'It smells burnt at night',
    data: { issues: ['no_heat', 7], private: 'x' },
    source: 'user_reported',
    authorUserId: 42,
    authorOrganizationId: null,
    journeyId: '5c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f',
  };
  const ownerships = { findOne: jest.fn(async (): Promise<object | null> => device) };
  const events = { find: jest.fn(async (): Promise<object[]> => [status, repair, declared]) };
  const parts = {
    find: jest.fn(async (): Promise<object[]> => [
      { id: 'p1', eventId: 'e2', name: 'Heating element', partNumber: 'HE-220', condition: 'reused' },
    ]),
  };
  const attachments = {
    find: jest.fn(async (): Promise<object[]> => [{ id: 'a1', eventId: 'e2' }]),
    findOne: jest.fn(async (): Promise<object | null> => ({
      id: 'a1',
      storageKey: 'private/tracking/a1.jpg',
      mimeType: 'image/jpeg',
      originalName: 'IMG_Léa.jpg',
    })),
  };
  const history = {
    indicators: jest.fn(async () => ({
      interventions: 2,
      lastIntervention: null,
      partsReplaced: 1,
      minutesSpent: 45,
      totalCost: 35,
    })),
  };
  let service: PassportsService;
  let controller: PassportsController;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new PassportsService(
      ownerships as never,
      events as never,
      parts as never,
      attachments as never,
      history as never,
    );
    controller = new PassportsController(service);
  });

  it('finds only a public device still there, by its code typed any way', async () => {
    await service.get('rc 7k3f9q');
    expect(ownerships.findOne).toHaveBeenCalledWith({
      where: { code: 'RC-7K3F9Q', passportPublic: true, archivedAt: IsNull() },
    });
  });

  it('shows its listed fields and nothing else', async () => {
    const passport = await service.get('RC-7K3F9Q');

    expect(passport).toEqual({
      code: 'RC-7K3F9Q',
      modelId: 877165,
      status: 'ready_for_sale',
      visualCondition: 'good',
      acquiredYear: 2021,
      interventions: 2,
      partsReplaced: 1,
      entries: [
        {
          type: 'status_changed',
          occurredAt: '2026-12-03',
          description: null,
          status: { from: 'in_repair', to: 'ready_for_sale' },
          journey: null,
          parts: [],
          source: 'system',
          verifiedBy: null,
          photos: [],
        },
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
    });
    const serialized = JSON.stringify(passport);
    for (const secret of ['rude', 'HE-220', 'F17ZK4XYN72J', 'Léa', '"cost"', '"durationMinutes"', 'minutesSpent', 'totalCost', 'burnt', '5c1d2e3f', 'private']) {
      expect(serialized).not.toContain(secret);
    }
  });

  it('reads the latest entries, and only the photos among their files', async () => {
    await service.get('RC-7K3F9Q');
    expect(events.find).toHaveBeenCalledWith(
      expect.objectContaining({ where: { ownershipId: 'o1' }, take: PASSPORT_ENTRIES }),
    );
    expect(attachments.find).toHaveBeenCalledWith(
      expect.objectContaining({ where: { eventId: In(['e3', 'e2', 'e1']), kind: 'photo' } }),
    );
  });

  it('leaves the year of purchase out when unknown, and has no entries to read files for', async () => {
    ownerships.findOne.mockResolvedValueOnce({ ...device, acquiredAt: null });
    events.find.mockResolvedValueOnce([]);
    const passport = await service.get('RC-7K3F9Q');
    expect(passport).toMatchObject({ acquiredYear: null, entries: [] });
    expect(parts.find).not.toHaveBeenCalled();
    expect(attachments.find).not.toHaveBeenCalled();
  });

  it('answers the same 404 for an unknown, private or archived device, and a code that is none', async () => {
    ownerships.findOne.mockResolvedValueOnce(null);
    await expect(service.get('RC-7K3F9Q')).rejects.toThrow(new NotFoundException(PASSPORT_NOT_FOUND));
    await expect(service.get('not a code!')).rejects.toThrow(new NotFoundException(PASSPORT_NOT_FOUND));
    expect(ownerships.findOne).toHaveBeenCalledTimes(1);
  });

  it("serves a photo of an entry: never a PDF nor the device's own", async () => {
    await expect(service.photo('RC-7K3F9Q', 'a1')).resolves.toEqual({
      storageKey: 'private/tracking/a1.jpg',
      mimeType: 'image/jpeg',
    });
    expect(attachments.findOne).toHaveBeenCalledWith({
      where: { id: 'a1', ownershipId: 'o1', kind: 'photo', eventId: Not(IsNull()) },
    });
    attachments.findOne.mockResolvedValueOnce(null);
    await expect(service.photo('RC-7K3F9Q', 'a9')).rejects.toThrow(new NotFoundException(PASSPORT_NOT_FOUND));
  });

  it('serves no photo of a device whose passport is private', async () => {
    ownerships.findOne.mockResolvedValueOnce(null);
    await expect(service.photo('RC-7K3F9Q', 'a1')).rejects.toThrow(new NotFoundException(PASSPORT_NOT_FOUND));
    expect(attachments.findOne).not.toHaveBeenCalled();
  });

  it('answers over TCP, a refusal with its status', async () => {
    await expect(controller.get({ code: 'RC-7K3F9Q' })).resolves.toMatchObject({ code: 'RC-7K3F9Q' });
    await expect(controller.photo({ code: 'RC-7K3F9Q', id: 'a1' })).resolves.toMatchObject({ mimeType: 'image/jpeg' });
    ownerships.findOne.mockResolvedValueOnce(null);
    const failure = await controller.get({ code: 'RC-7K3F9Q' }).catch((e) => e);
    expect(failure).toBeInstanceOf(RpcException);
    expect((failure as RpcException).getError()).toEqual({ message: PASSPORT_NOT_FOUND, status: 404 });
  });
});
