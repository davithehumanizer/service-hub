import { Test } from '@nestjs/testing';
import { HttpException, HttpStatus } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { RpcException } from '@nestjs/microservices';
import { of, throwError } from 'rxjs';
import { ActorResolver } from 'src/organizations/actor';
import { DeviceModelResolver } from 'src/devices/device-model-resolver.service';
import { RoleCacheService } from 'src/roles/role-cache.service';
import { mockAuthService } from 'src/auth/__test__/mocks/auth-service.mock';
import { TrackingDashboardController } from '../tracking-dashboard.controller';

const ORG = '0f9c2b4e-1d2a-4c3b-9e8f-7a6b5c4d3e2f';

describe('TrackingDashboardController', () => {
  let controller: TrackingDashboardController;
  const user = { user: { id: 7 } };
  const person = { userId: 7, organizationId: null, organizationCode: null, orgRole: null };
  const member = { userId: 7, organizationId: ORG, organizationCode: 'RC', orgRole: 'member' };
  const repair = {
    code: 'RC-7K3F9Q',
    modelId: 1,
    nickname: null,
    type: 'repair',
    occurredAt: '2026-12-02',
    createdAt: '2026-12-02T10:00:00.000Z',
    description: 'Heating element replaced',
    data: null,
    authorUserId: 7,
    held: true,
  };
  const statusChange = {
    ...repair,
    type: 'status_changed',
    description: null,
    data: { from: 'in_repair', to: 'ready_for_sale' },
    authorUserId: 9,
  };
  const organization = {
    month: { received: 4, released: 2, interventions: 6, minutesSpent: 135, cost: 42.5 },
    timeToSale: { averageDays: 3.25, devices: 2 },
    stale: {
      items: [
        {
          code: 'RC-AAAAAA',
          modelId: 2,
          nickname: 'Shop window',
          status: 'ready_for_sale',
          statusChangedAt: '2026-10-01T00:00:00.000Z',
        },
      ],
      total: 3,
    },
    // A repaired toaster, a repaired lamp with no factor, a device gone from the catalogue.
    impact: { since: '2026-11-04', repairedModelIds: [1, 2, null], partsReused: 5 },
  };
  const byStatus = { in_repair: 2, ready_for_sale: 1, left: 4 };
  const ownership = { send: jest.fn() };
  const users = { send: jest.fn() };
  const adapters = { send: jest.fn() };
  const actors = { of: jest.fn() };
  const resolver = {
    models: jest.fn(async () => [
      {
        id: 1,
        brand: 'Moulinex',
        name: 'Subito',
        thumbnail: '',
        categories: [
          { id: 1, name: 'Petit électroménager', canonicalName: 'Small kitchen item' },
          { id: 2, name: 'Grille-pain', canonicalName: 'Toaster' },
        ],
      },
      {
        id: 2,
        brand: 'Ikea',
        name: 'Tertial',
        thumbnail: '',
        categories: [{ id: 3, name: 'Lampe', canonicalName: 'Lamp' }],
      },
    ]),
  };
  const factors: Record<string, number> = { Toaster: 12.4 };

  beforeEach(async () => {
    jest.clearAllMocks();
    users.send.mockReturnValue(
      of([
        { userId: 7, email: 'lea@example.org', firstName: 'Lea', lastName: 'Martin' },
        { userId: 8, email: 'sam@example.org', firstName: null, lastName: null },
      ]),
    );
    adapters.send.mockImplementation((_cmd, { deviceType }) =>
      of(deviceType in factors ? { co2: factors[deviceType] } : null),
    );
    const module = await Test.createTestingModule({
      controllers: [TrackingDashboardController],
      providers: [
        { provide: 'OWNERSHIP_SERVICE', useValue: ownership },
        { provide: 'USER_SERVICE', useValue: users },
        { provide: 'EXTERNAL_ADAPTERS_SERVICE', useValue: adapters },
        { provide: DeviceModelResolver, useValue: resolver },
        { provide: ActorResolver, useValue: actors },
        mockAuthService(),
        { provide: RoleCacheService, useValue: { getGuestRole: jest.fn() } },
      ],
    }).compile();
    controller = module.get(TrackingDashboardController);
  });

  it('is for signed-in users with tracking.use', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, TrackingDashboardController)).toHaveLength(2);
    expect(Reflect.getMetadata('permissions', controller.dashboard)).toEqual(['tracking.use']);
  });

  it("gives a person their devices and interventions, named, with nobody's name", async () => {
    actors.of.mockResolvedValue(person);
    ownership.send.mockReturnValue(
      of({ space: 'personal', byStatus, recent: [repair], organization: null }),
    );

    const dashboard = await controller.dashboard(user, {}, 'fr-BE,fr;q=0.9');

    expect(ownership.send).toHaveBeenCalledWith(
      { cmd: 'tracking_dashboard' },
      { actor: person, space: undefined, since: undefined },
    );
    expect(resolver.models).toHaveBeenCalledWith([1], 'fr');
    expect(dashboard).toEqual({
      space: 'personal',
      byStatus,
      recent: [
        {
          code: 'RC-7K3F9Q',
          device: 'Moulinex Subito',
          nickname: null,
          type: 'repair',
          occurredAt: '2026-12-02',
          createdAt: repair.createdAt,
          description: 'Heating element replaced',
          status: null,
          author: null,
          held: true,
        },
      ],
      organization: null,
    });
    expect(users.send).not.toHaveBeenCalled();
    expect(adapters.send).not.toHaveBeenCalled();
  });

  it("gives an organization its figures, who entered what, and what waits", async () => {
    actors.of.mockResolvedValue(member);
    ownership.send.mockReturnValue(
      of({
        space: 'organization',
        byStatus,
        recent: [repair, statusChange, { ...repair, authorUserId: 8 }],
        organization,
      }),
    );

    const dashboard = await controller.dashboard(user, { space: 'organization', since: '2026-11-04' });

    expect(ownership.send).toHaveBeenCalledWith(
      { cmd: 'tracking_dashboard' },
      { actor: member, space: 'organization', since: '2026-11-04' },
    );
    expect(users.send).toHaveBeenCalledWith(
      { cmd: 'organization_members' },
      { organizationId: ORG, userId: 7 },
    );
    // A member without a name by their e-mail, as on the members page; a former member's entry without one.
    expect(dashboard.recent.map((e) => e.author)).toEqual(['Lea Martin', null, 'sam@example.org']);
    expect(dashboard.recent[1].status).toEqual({ from: 'in_repair', to: 'ready_for_sale' });
    expect(dashboard.organization?.month).toEqual({ active: 3, ...organization.month });
    expect(dashboard.organization?.stale).toEqual({
      items: [
        {
          code: 'RC-AAAAAA',
          device: 'Ikea Tertial',
          nickname: 'Shop window',
          status: 'ready_for_sale',
          since: '2026-10-01T00:00:00.000Z',
        },
      ],
      total: 3,
    });
  });

  it('estimates CO2e on the repaired devices whose category has a factor, and says on how many', async () => {
    actors.of.mockResolvedValue(member);
    ownership.send.mockReturnValue(
      of({ space: 'organization', byStatus, recent: [], organization }),
    );

    const dashboard = await controller.dashboard(user, { space: 'organization' });

    expect(dashboard.organization?.impact).toEqual({
      since: '2026-11-04',
      repaired: 3,
      co2Kg: 12.4,
      estimatedOn: 1,
      partsReused: 5,
    });
    // The first category without a factor gives way to the next one.
    expect(adapters.send).toHaveBeenCalledWith(
      { cmd: 'fetch-impact-metrics' },
      { deviceType: 'Small kitchen item' },
    );
    // Nothing to name: no members asked.
    expect(users.send).not.toHaveBeenCalled();

    // Reference data: asked once.
    adapters.send.mockClear();
    await controller.dashboard(user, { space: 'organization' });
    expect(adapters.send).not.toHaveBeenCalled();
  });

  it('shows no CO2e rather than zero when no repaired device has a factor, and asks again after a failure', async () => {
    actors.of.mockResolvedValue(member);
    adapters.send.mockReturnValue(throwError(() => new Error('down')));
    ownership.send.mockReturnValue(
      of({
        space: 'organization',
        byStatus: {},
        recent: [],
        organization: { ...organization, impact: { ...organization.impact, repairedModelIds: [1] } },
      }),
    );

    const dashboard = await controller.dashboard(user, { space: 'organization' });
    expect(dashboard.organization?.impact).toMatchObject({ repaired: 1, co2Kg: null, estimatedOn: 0 });
    expect(dashboard.organization?.month.active).toBe(0);

    adapters.send.mockClear();
    await controller.dashboard(user, { space: 'organization' });
    expect(adapters.send).toHaveBeenCalled();
  });

  it('shows entries without names when user-management cannot say', async () => {
    actors.of.mockResolvedValue(member);
    users.send.mockReturnValue(throwError(() => new Error('down')));
    ownership.send.mockReturnValue(
      of({ space: 'organization', byStatus, recent: [repair], organization }),
    );
    const dashboard = await controller.dashboard(user, { space: 'organization' });
    expect(dashboard.recent[0].author).toBeNull();
  });

  it("refuses the organization's space to someone in none, with its status", async () => {
    actors.of.mockResolvedValue(person);
    ownership.send.mockReturnValue(
      throwError(() => new RpcException({ message: 'NOT_IN_AN_ORGANIZATION', status: 403 }).getError()),
    );
    const failure = await controller.dashboard(user, { space: 'organization' }).catch((e) => e);
    expect(failure).toBeInstanceOf(HttpException);
    expect(failure.getStatus()).toBe(HttpStatus.FORBIDDEN);
    expect(failure.message).toBe('NOT_IN_AN_ORGANIZATION');
  });
});
