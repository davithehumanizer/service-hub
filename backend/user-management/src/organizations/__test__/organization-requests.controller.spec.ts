import { ConflictException } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { OrganizationRequestsController } from '../organization-requests.controller';

describe('OrganizationRequestsController', () => {
  const service = {
    codeStatus: jest.fn(async () => 'available'),
    mine: jest.fn(async () => ({ request: null, prefill: null })),
    submit: jest.fn(async () => ({ id: 'req-1' })),
    pending: jest.fn(async () => []),
    approve: jest.fn(async () => ({})),
    reject: jest.fn(async () => ({})),
  };
  const controller = new OrganizationRequestsController(service as never);

  it('passes each command to the service', async () => {
    await expect(controller.code({ code: 'RCC' })).resolves.toEqual({ code: 'RCC', status: 'available' });
    await controller.mine({ userId: 7 });
    const input = { name: 'A', code: 'AB', type: 'other' as const, city: 'Gent' };
    await controller.submit({ userId: 7, ...input });
    await controller.pending();
    await controller.approve({ requestId: 'req-1', userId: 1, code: 'XY' });
    await controller.reject({ requestId: 'req-1', userId: 1, reason: 'No' });
    expect(service.mine).toHaveBeenCalledWith(7);
    expect(service.submit).toHaveBeenCalledWith(7, input);
    expect(service.approve).toHaveBeenCalledWith('req-1', 1, { name: undefined, code: 'XY' });
    expect(service.reject).toHaveBeenCalledWith('req-1', 1, 'No');
  });

  it('passes a refusal on with its message and its status', async () => {
    service.submit.mockRejectedValueOnce(new ConflictException('REQUEST_ALREADY_PENDING'));
    const refused = await controller
      .submit({ userId: 7, name: 'A', code: 'AB', type: 'other', city: 'Gent' })
      .catch((error: RpcException) => error.getError());
    expect(refused).toEqual({ message: 'REQUEST_ALREADY_PENDING', status: 409 });
  });
});
