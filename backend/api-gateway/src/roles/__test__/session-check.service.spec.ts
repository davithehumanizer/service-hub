import { Logger } from '@nestjs/common';
import { of, throwError } from 'rxjs';
import { SessionCheckService } from '../session-check.service';

describe('SessionCheckService', () => {
  let users: { send: jest.Mock };
  let service: SessionCheckService;
  const answer = (sessions: object) => users.send.mockReturnValueOnce(of(sessions));

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    users = { send: jest.fn() };
    service = new SessionCheckService(users as never);
  });

  it('refuses a deleted account, and a token issued before its sessions ended', async () => {
    answer({ exists: false, validAfter: null });
    await expect(service.accepts(7, 100)).resolves.toBe(false);
    expect(users.send).toHaveBeenCalledWith({ cmd: 'account_sessions' }, { userId: 7 });

    answer({ exists: true, validAfter: 200 });
    await expect(service.accepts(8, 199)).resolves.toBe(false);
    await expect(service.accepts(8, 200)).resolves.toBe(true);
    // Without its issue time, only that the account exists.
    await expect(service.accepts(8)).resolves.toBe(true);

    answer({ exists: true, validAfter: null });
    await expect(service.accepts(9, 1)).resolves.toBe(true);
  });

  it('asks once a minute per account, and again once this gateway ended its sessions', async () => {
    answer({ exists: true, validAfter: null });
    await service.accepts(7, 1);
    await service.accepts(7, 1);
    expect(users.send).toHaveBeenCalledTimes(1);
    service.forget(7);
    answer({ exists: false, validAfter: null });
    await expect(service.accepts(7, 1)).resolves.toBe(false);
    expect(users.send).toHaveBeenCalledTimes(2);
  });

  it('lets a token through when user-management does not answer, and asks again next time', async () => {
    users.send.mockReturnValueOnce(throwError(() => new Error('down')));
    await expect(service.accepts(7, 1)).resolves.toBe(true);
    answer({ exists: false, validAfter: null });
    await expect(service.accepts(7, 1)).resolves.toBe(false);
  });

  it('checks nothing for what is not an account', async () => {
    await expect(service.accepts(undefined, 1)).resolves.toBe(true);
    await expect(service.accepts('importer', 1)).resolves.toBe(true);
    expect(users.send).not.toHaveBeenCalled();
  });
});
