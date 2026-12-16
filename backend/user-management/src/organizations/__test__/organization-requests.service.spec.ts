import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { OrganizationRequestsService } from '../organization-requests.service';

const repository = () => ({
  find: jest.fn(async (_options?: object): Promise<unknown[]> => []),
  findOne: jest.fn(async (_options?: object): Promise<unknown> => null),
  create: jest.fn((row: object) => ({ ...row })),
  save: jest.fn(async (row: object): Promise<Record<string, unknown>> => ({
    id: 'req-1',
    createdAt: new Date('2026-12-16'),
    ...row,
  })),
  update: jest.fn(async () => ({})),
});

const input = {
  name: ' Repair Café Centre ',
  code: ' rcc ',
  type: 'repair_workshop' as const,
  city: ' Lille ',
  website: '  ',
  vatNumber: null,
  message: ' Hello ',
};

const pendingRequest = (extra: object = {}) => ({
  id: 'req-1',
  userId: 7,
  name: 'Repair Café Centre',
  code: 'RCC',
  type: 'repair_workshop',
  city: 'Lille',
  website: null,
  vatNumber: null,
  message: null,
  status: 'pending',
  reason: null,
  createdAt: new Date('2026-12-16'),
  decidedAt: null,
  ...extra,
});

describe('OrganizationRequestsService', () => {
  let requests: ReturnType<typeof repository> & { manager: { transaction: jest.Mock } };
  let organizations: ReturnType<typeof repository>;
  let members: ReturnType<typeof repository>;
  let users: ReturnType<typeof repository>;
  let transaction: { save: jest.Mock; create: jest.Mock; update: jest.Mock };
  let sendAwaited: jest.Mock;
  let findByRole: jest.Mock;
  let service: OrganizationRequestsService;

  const author = {
    id: 7,
    email: 'author@example.org',
    profile: { firstName: 'Léa', lastName: 'Martin', language: 'fr' },
  };
  const admins = [
    { id: 1, email: 'one@example.org', profile: { language: 'de' } },
    { id: 2, email: 'two@example.org', profile: null },
  ];

  beforeEach(() => {
    transaction = {
      save: jest.fn(async (row: object) => ({ id: 'org-9', createdAt: new Date(), ...row })),
      create: jest.fn((_entity: unknown, row: object) => row),
      update: jest.fn(async () => ({})),
    };
    requests = Object.assign(repository(), {
      manager: {
        transaction: jest.fn(async (work: (m: object) => Promise<unknown>) => work(transaction)),
      },
    });
    organizations = repository();
    members = repository();
    users = repository();
    users.findOne.mockImplementation(async () => author);
    sendAwaited = jest.fn(async () => true);
    findByRole = jest.fn(async () => admins);
    service = new OrganizationRequestsService(
      requests as never,
      organizations as never,
      members as never,
      users as never,
      { sendAwaited, findByRole } as never,
      { get: () => 'https://hub.example' } as never,
    );
  });

  describe('codeStatus', () => {
    it.each(['A', 'TOOLONG7', 'R-C', 'sh'])('finds %s malformed or reserved', async (code) => {
      await expect(service.codeStatus(code)).resolves.toBe('invalid');
    });

    it('finds a code an organization has taken', async () => {
      organizations.findOne.mockResolvedValue({ id: 'org-1' });
      await expect(service.codeStatus('rcc')).resolves.toBe('taken');
      expect(organizations.findOne).toHaveBeenCalledWith({ where: { code: 'RCC' } });
    });

    it('finds a code another request waits for, but not the request itself', async () => {
      requests.findOne.mockResolvedValue({ id: 'req-2' });
      await expect(service.codeStatus('RCC')).resolves.toBe('requested');
      await expect(service.codeStatus('RCC', 'req-2')).resolves.toBe('available');
    });

    it('finds a free code available', async () => {
      await expect(service.codeStatus('RCC')).resolves.toBe('available');
    });
  });

  describe('mine', () => {
    it("gives the latest request, and a repairer's profile to fill a new one with", async () => {
      requests.findOne.mockResolvedValue(pendingRequest({ status: 'rejected', reason: 'Unknown' }));
      users.findOne.mockResolvedValue({
        ...author,
        repairerProfile: { businessName: 'Fix It', city: 'Gent', website: 'fixit.example', vatNumber: 'BE0123' },
      });
      const mine = await service.mine(7);
      expect(mine.request).toMatchObject({ status: 'rejected', reason: 'Unknown' });
      expect(mine.prefill).toEqual({
        name: 'Fix It',
        city: 'Gent',
        website: 'fixit.example',
        vatNumber: 'BE0123',
        type: 'repair_workshop',
      });
    });

    it('gives nothing to someone who never asked and has no repairer profile', async () => {
      await expect(service.mine(7)).resolves.toEqual({ request: null, prefill: null });
    });
  });

  describe('submit', () => {
    it('keeps the request, trimmed, its code in capitals', async () => {
      const view = await service.submit(7, input);
      expect(requests.create).toHaveBeenCalledWith({
        userId: 7,
        name: 'Repair Café Centre',
        code: 'RCC',
        type: 'repair_workshop',
        city: 'Lille',
        website: null,
        vatNumber: null,
        message: 'Hello',
        status: 'pending',
      });
      expect(view).toMatchObject({ id: 'req-1', status: 'pending', code: 'RCC' });
    });

    it('tells every administrator, each in their language, with a link to the request', async () => {
      await service.submit(7, input);
      expect(findByRole).toHaveBeenCalledWith('admin');
      expect(sendAwaited).toHaveBeenCalledTimes(2);
      const [toOne, toTwo] = sendAwaited.mock.calls.map(([mail]) => mail);
      expect(toOne.to).toBe('one@example.org');
      expect(toOne.subject).toBe('Antrag auf eine Organisation: Repair Café Centre');
      expect(toOne.text).toContain('Léa Martin');
      expect(toOne.text).toContain('https://hub.example/app/admin/organizations?request=req-1');
      expect(toTwo.subject).toBe('Organization request: Repair Café Centre');
    });

    it('keeps the request when an e-mail does not leave', async () => {
      sendAwaited.mockResolvedValueOnce(false).mockRejectedValueOnce(new Error('down'));
      await expect(service.submit(7, input)).resolves.toMatchObject({ status: 'pending' });
    });

    it.each([
      [{ name: ' ' }, 'ORGANIZATION_NAME_REQUIRED'],
      [{ city: '' }, 'ORGANIZATION_CITY_REQUIRED'],
      [{ type: 'bakery' }, 'ORGANIZATION_TYPE_INVALID'],
      [{ code: 'SH' }, 'ORGANIZATION_CODE_INVALID'],
    ])('refuses %o', async (wrong, code) => {
      await expect(service.submit(7, { ...input, ...(wrong as object) } as never)).rejects.toEqual(
        new BadRequestException(code),
      );
      expect(requests.save).not.toHaveBeenCalled();
    });

    it('refuses a member of an organization', async () => {
      members.findOne.mockResolvedValue({ userId: 7 });
      await expect(service.submit(7, input)).rejects.toEqual(
        new ConflictException('ALREADY_IN_AN_ORGANIZATION'),
      );
    });

    it('refuses a second request while one waits', async () => {
      requests.findOne.mockResolvedValueOnce(pendingRequest());
      await expect(service.submit(7, input)).rejects.toEqual(
        new ConflictException('REQUEST_ALREADY_PENDING'),
      );
    });

    it('refuses a code taken, or waited for by another request', async () => {
      organizations.findOne.mockResolvedValueOnce({ id: 'org-1' });
      await expect(service.submit(7, input)).rejects.toEqual(
        new ConflictException('ORGANIZATION_CODE_TAKEN'),
      );
      requests.findOne
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(pendingRequest({ id: 'req-2', userId: 8 }));
      await expect(service.submit(7, input)).rejects.toEqual(
        new ConflictException('ORGANIZATION_CODE_REQUESTED'),
      );
    });

    it.each([
      ['IDX_organization_requests_pending_user', 'REQUEST_ALREADY_PENDING'],
      ['IDX_organization_requests_pending_code', 'ORGANIZATION_CODE_REQUESTED'],
    ])('lets the index %s decide between two requests sent at once', async (constraint, code) => {
      requests.save.mockRejectedValueOnce({ constraint });
      await expect(service.submit(7, input)).rejects.toEqual(new ConflictException(code));
    });
  });

  it('lists what waits with who asked', async () => {
    requests.find.mockResolvedValue([{ ...pendingRequest(), user: author }]);
    const [first] = await service.pending();
    expect(first).toMatchObject({
      id: 'req-1',
      requester: { userId: 7, email: 'author@example.org', name: 'Léa Martin' },
    });
  });

  describe('approve', () => {
    beforeEach(() => {
      requests.findOne.mockImplementation(async (options?: object) => {
        const where = (options as { where: Record<string, unknown> }).where;
        if (where.id === 'req-1') return pendingRequest();
        return null;
      });
    });

    it('creates the organization, its author as manager, and closes the request', async () => {
      const approved = await service.approve('req-1', 1);
      expect(transaction.create).toHaveBeenCalledWith(expect.anything(), { name: 'Repair Café Centre', code: 'RCC' });
      expect(transaction.create).toHaveBeenCalledWith(expect.anything(), {
        organizationId: 'org-9',
        userId: 7,
        role: 'manager',
      });
      expect(transaction.update).toHaveBeenCalledWith(
        expect.anything(),
        'req-1',
        expect.objectContaining({ status: 'approved', organizationId: 'org-9', decidedByUserId: 1 }),
      );
      expect(approved.organization).toMatchObject({ id: 'org-9', code: 'RCC' });
      expect(approved.emailSent).toBe(true);
      const [mail] = sendAwaited.mock.calls[0];
      expect(mail.to).toBe('author@example.org');
      expect(mail.subject).toBe('Repair Café Centre est prête sur le Service Hub');
      expect(mail.text).toContain('https://hub.example/app/tracking');
    });

    it('takes the name and the code the administrator corrected', async () => {
      await service.approve('req-1', 1, { name: ' Repair Café du Centre ', code: 'rcdc' });
      expect(transaction.create).toHaveBeenCalledWith(expect.anything(), {
        name: 'Repair Café du Centre',
        code: 'RCDC',
      });
    });

    it('refuses a code taken meanwhile', async () => {
      organizations.findOne.mockResolvedValue({ id: 'org-1' });
      await expect(service.approve('req-1', 1)).rejects.toEqual(
        new ConflictException('ORGANIZATION_CODE_TAKEN'),
      );
      expect(requests.manager.transaction).not.toHaveBeenCalled();
    });

    it('refuses an author who joined an organization meanwhile', async () => {
      members.findOne.mockResolvedValue({ userId: 7 });
      await expect(service.approve('req-1', 1)).rejects.toEqual(
        new ConflictException('ALREADY_IN_AN_ORGANIZATION'),
      );
    });

    it.each([
      ['IDX_organizations_code', 'ORGANIZATION_CODE_TAKEN'],
      ['IDX_organization_members_user', 'ALREADY_IN_AN_ORGANIZATION'],
    ])('lets the index %s decide a race', async (constraint, code) => {
      transaction.save.mockRejectedValueOnce({ constraint });
      await expect(service.approve('req-1', 1)).rejects.toEqual(new ConflictException(code));
    });

    it('refuses an unknown request, and one already decided', async () => {
      await expect(service.approve('req-0', 1)).rejects.toEqual(
        new NotFoundException('REQUEST_NOT_FOUND'),
      );
      requests.findOne.mockResolvedValue(pendingRequest({ status: 'rejected' }));
      await expect(service.approve('req-1', 1)).rejects.toEqual(
        new ConflictException('REQUEST_CLOSED'),
      );
    });

    it('says when the author could not be told', async () => {
      users.findOne.mockResolvedValue(null);
      await expect(service.approve('req-1', 1)).resolves.toMatchObject({ emailSent: false });
    });
  });

  describe('reject', () => {
    it('closes the request with its reason, and tells its author', async () => {
      requests.findOne.mockResolvedValue(pendingRequest());
      const rejected = await service.reject('req-1', 1, ' Not a workshop ');
      expect(requests.save).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'rejected', reason: 'Not a workshop', decidedByUserId: 1 }),
      );
      expect(rejected.request).toMatchObject({ status: 'rejected', reason: 'Not a workshop' });
      const [mail] = sendAwaited.mock.calls[0];
      expect(mail.text).toContain('Motif indiqué: Not a workshop');
      expect(mail.text).toContain('https://hub.example/app/tracking/organization');
    });

    it('needs no reason', async () => {
      requests.findOne.mockResolvedValue(pendingRequest());
      const rejected = await service.reject('req-1', 1);
      expect(rejected.request.reason).toBeNull();
      expect(sendAwaited.mock.calls[0][0].text).not.toContain('Motif');
    });
  });
});
