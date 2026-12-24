import { RpcException } from '@nestjs/microservices';
import { BadRequestException } from '@nestjs/common';
import { AccountController } from '../account.controller';

describe('AccountController', () => {
  const account = {
    changePassword: jest.fn(),
    requestEmailChange: jest.fn(async () => ({ sent: true })),
    confirmEmailChange: jest.fn(async () => ({ email: 'new@example.org' })),
    formerEmails: jest.fn(async () => []),
    formerEmailsCarried: jest.fn(),
    requestDeletion: jest.fn(async () => ({ sent: true })),
    deletionTarget: jest.fn(async () => ({ userId: 7, email: 'me@example.org' })),
    endSessions: jest.fn(),
    sessions: jest.fn(async () => ({ exists: true, validAfter: null })),
    forget: jest.fn(),
    export: jest.fn(async () => ({ account: {} })),
  };
  const controller = new AccountController(account as never);

  it('passes each call on', async () => {
    await expect(controller.changePassword({ userId: 7, current: 'a', next: 'b' })).resolves.toEqual({ success: true });
    expect(account.changePassword).toHaveBeenCalledWith(7, 'a', 'b');
    await controller.requestEmailChange({ userId: 7, email: 'e', password: 'p', locale: 'fr' });
    expect(account.requestEmailChange).toHaveBeenCalledWith(7, 'e', 'p', 'fr');
    await expect(controller.confirmEmailChange({ token: 't' })).resolves.toEqual({ email: 'new@example.org' });
    await expect(controller.formerEmails({ userId: 7 })).resolves.toEqual([]);
    await controller.formerEmails({});
    expect(account.formerEmails.mock.calls).toEqual([[7], [undefined]]);
    await expect(controller.formerEmailsCarried({ userId: 7, former: ['o'] })).resolves.toEqual({ success: true });
    expect(account.formerEmailsCarried).toHaveBeenCalledWith(7, ['o']);
    await controller.requestDeletion({ userId: 7, locale: 'nl' });
    expect(account.requestDeletion).toHaveBeenCalledWith(7, 'nl');
    await expect(controller.deletionTarget({ token: 't' })).resolves.toEqual({ userId: 7, email: 'me@example.org' });
    await expect(controller.endSessions({ userId: 7 })).resolves.toEqual({ success: true });
    await expect(controller.sessions({ userId: 7 })).resolves.toEqual({ exists: true, validAfter: null });
    await expect(controller.forget({ userId: 7 })).resolves.toEqual({ success: true });
    await expect(controller.export({ userId: 7 })).resolves.toEqual({ account: {} });
  });

  it('gives the gateway the reason and its status', async () => {
    account.changePassword.mockRejectedValueOnce(new BadRequestException('WRONG_PASSWORD'));
    const error = await controller
      .changePassword({ userId: 7, current: 'a', next: 'b' })
      .catch((e: RpcException) => e.getError());
    expect(error).toEqual({ message: 'WRONG_PASSWORD', status: 400 });
  });
});
