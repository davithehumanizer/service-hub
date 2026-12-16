import { Test, TestingModule } from '@nestjs/testing';
import { HttpStatus, Logger } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { of, throwError } from 'rxjs';
import { RoleCacheService } from 'src/roles/role-cache.service';
import { mockAuthService } from 'src/auth/__test__/mocks/auth-service.mock';
import {
  AdminOrganizationRequestsController,
  OrganizationRequestsController,
} from '../organization-requests.controller';
import {
  ApproveOrganizationRequestDto,
  CodeAvailabilityQueryDto,
  RejectOrganizationRequestDto,
  SubmitOrganizationRequestDto,
} from '../dto/organization-request.dto';

const REQUEST = '6a1f0c2e-3b4d-4e5f-8a9b-0c1d2e3f4a5b';

describe('Organization request routes', () => {
  const users = { send: jest.fn() };
  const user = { user: { id: 42 } };
  const request = {
    id: REQUEST,
    name: 'Repair Café Centre',
    code: 'RCC',
    type: 'repair_workshop',
    city: 'Lille',
    message: 'Private words',
    status: 'pending',
  };
  let requests: OrganizationRequestsController;
  let admin: AdminOrganizationRequestsController;

  const log = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  const logged = (event: string) =>
    log.mock.calls.find(([, data]) => (data as { event?: string })?.event === event)?.[1];
  const sent = (cmd: string) => users.send.mock.calls.find(([pattern]) => pattern.cmd === cmd)?.[1];

  beforeEach(async () => {
    jest.clearAllMocks();
    users.send.mockReturnValue(of(request));
    const module: TestingModule = await Test.createTestingModule({
      controllers: [OrganizationRequestsController, AdminOrganizationRequestsController],
      providers: [
        { provide: 'USER_SERVICE', useValue: users },
        mockAuthService(),
        { provide: RoleCacheService, useValue: { getGuestRole: jest.fn() } },
      ],
    }).compile();
    requests = module.get(OrganizationRequestsController);
    admin = module.get(AdminOrganizationRequestsController);
  });

  it('guards each route with its permission', () => {
    const permissionOf = (handler: unknown) => Reflect.getMetadata('permissions', handler as object);
    for (const handler of [requests.mine, requests.codeAvailability, requests.submit]) {
      expect(permissionOf(handler)).toEqual(['organization.request']);
    }
    for (const handler of [admin.pending, admin.approve, admin.reject]) {
      expect(permissionOf(handler)).toEqual(['organization.admin']);
    }
  });

  it("gives the signed-in user's request, an OAuth2 caller's included", async () => {
    users.send.mockReturnValue(of({ request: null, prefill: null }));
    expect(await requests.mine({ user: { sub: '42' } })).toEqual({ request: null, prefill: null });
    expect(sent('organization_request_mine')).toEqual({ userId: 42 });
  });

  it('refuses a guest before asking anything', async () => {
    await expect(requests.mine({ user: undefined })).rejects.toMatchObject({ status: HttpStatus.FORBIDDEN });
    expect(users.send).not.toHaveBeenCalled();
  });

  it('asks whether a code is free', async () => {
    users.send.mockReturnValue(of({ code: 'RCC', status: 'requested' }));
    expect(await requests.codeAvailability({ code: 'RCC' })).toEqual({ code: 'RCC', status: 'requested' });
    expect(sent('organization_request_code')).toEqual({ code: 'RCC' });
  });

  it('sends a request, and logs its code and type but never its message', async () => {
    const body = {
      name: 'Repair Café Centre',
      code: 'RCC',
      type: 'repair_workshop',
      city: 'Lille',
      message: 'Private words',
    } as SubmitOrganizationRequestDto;
    expect(await requests.submit(user, body)).toEqual(request);
    expect(sent('organization_request_submit')).toEqual({
      userId: 42,
      ...body,
      website: undefined,
      vatNumber: undefined,
    });
    expect(logged('tracking_organization_requested')).toEqual({
      event: 'tracking_organization_requested',
      category: 'device_tracking',
      userId: 42,
      requestId: REQUEST,
      organizationCode: 'RCC',
      organizationType: 'repair_workshop',
    });
  });

  it("passes a refusal on with user-management's status", async () => {
    users.send.mockReturnValue(throwError(() => ({ message: 'REQUEST_ALREADY_PENDING', status: 409 })));
    await expect(
      requests.submit(user, { name: 'A', code: 'AB', type: 'other', city: 'X' } as SubmitOrganizationRequestDto),
    ).rejects.toMatchObject({ status: 409, message: 'REQUEST_ALREADY_PENDING' });
    expect(logged('tracking_organization_requested')).toBeUndefined();
  });

  it('lists the pending requests for the administrator', async () => {
    users.send.mockReturnValue(of([]));
    expect(await admin.pending()).toEqual([]);
    expect(sent('organization_requests_pending')).toEqual({});
  });

  it('approves a request, the name and the code corrected, and logs it', async () => {
    users.send.mockReturnValue(
      of({ request: { ...request, status: 'approved' }, organization: { id: 'org-9', code: 'RCDC' }, emailSent: true }),
    );
    await admin.approve(user, REQUEST, { name: 'Repair Café du Centre', code: 'RCDC' });
    expect(sent('organization_request_approve')).toEqual({
      requestId: REQUEST,
      userId: 42,
      name: 'Repair Café du Centre',
      code: 'RCDC',
    });
    expect(logged('tracking_organization_request_approved')).toEqual({
      event: 'tracking_organization_request_approved',
      category: 'device_tracking',
      userId: 42,
      requestId: REQUEST,
      organizationCode: 'RCDC',
      organizationType: 'repair_workshop',
      emailSent: true,
    });
  });

  it('rejects a request, and logs it without the reason', async () => {
    users.send.mockReturnValue(of({ request: { ...request, status: 'rejected', reason: 'Why' }, emailSent: false }));
    await admin.reject(user, REQUEST, { reason: 'Why' });
    expect(sent('organization_request_reject')).toEqual({ requestId: REQUEST, userId: 42, reason: 'Why' });
    expect(logged('tracking_organization_request_rejected')).toEqual({
      event: 'tracking_organization_request_rejected',
      category: 'device_tracking',
      userId: 42,
      requestId: REQUEST,
      organizationCode: 'RCC',
      organizationType: 'repair_workshop',
      emailSent: false,
    });
  });

  describe('DTOs', () => {
    const errorsOf = async (cls: new () => object, plain: object) =>
      (await validate(plainToInstance(cls, plain))).map((error) => error.property);

    it('trims a request and puts its code in capitals', async () => {
      const body = plainToInstance(SubmitOrganizationRequestDto, {
        name: ' Repair Café ',
        code: ' rcc ',
        type: 'reuse_shop',
        city: ' Lille ',
        website: ' https://x.example ',
      });
      expect(body).toMatchObject({ name: 'Repair Café', code: 'RCC', city: 'Lille', website: 'https://x.example' });
      expect(await validate(body)).toEqual([]);
    });

    it('refuses a request without its required fields, or with a wrong type or code', async () => {
      expect(await errorsOf(SubmitOrganizationRequestDto, { name: ' ', code: 'R-C', type: 'bakery', city: '' })).toEqual(
        ['name', 'code', 'type', 'city'],
      );
      expect(
        await errorsOf(SubmitOrganizationRequestDto, {
          name: 'A',
          code: 'AB',
          type: 'other',
          city: 'X',
          message: 'x'.repeat(1001),
        }),
      ).toEqual(['message']);
    });

    it('lets any code be asked about, the answer saying whether it is valid', async () => {
      const query = plainToInstance(CodeAvailabilityQueryDto, { code: ' r-c ' });
      expect(query.code).toBe('R-C');
      expect(await validate(query)).toEqual([]);
    });

    it('takes an approval with nothing corrected, and refuses a wrong code', async () => {
      expect(await errorsOf(ApproveOrganizationRequestDto, {})).toEqual([]);
      expect(await errorsOf(ApproveOrganizationRequestDto, { name: ' ', code: 'TOOLONG' })).toEqual(['name', 'code']);
    });

    it('takes a refusal with or without a reason', async () => {
      expect(await errorsOf(RejectOrganizationRequestDto, {})).toEqual([]);
      expect(await errorsOf(RejectOrganizationRequestDto, { reason: 'x'.repeat(1001) })).toEqual(['reason']);
    });
  });
});
