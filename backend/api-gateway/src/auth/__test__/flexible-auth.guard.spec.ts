/* eslint-disable @typescript-eslint/no-unused-vars */
/* eslint-disable @typescript-eslint/no-unsafe-return */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/require-await */
import {
  ExecutionContext,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { ClientProxy } from '@nestjs/microservices';
import { of, throwError } from 'rxjs';
import { FlexibleAuthGuard } from '../flexible-auth.guard';
import { RoleCacheService } from 'src/roles/role-cache.service';
import { AuthGuard } from '@nestjs/passport';

describe('FlexibleAuthGuard', () => {
  let guard: FlexibleAuthGuard;
  let authService: ClientProxy;
  let roleCacheService: RoleCacheService;

  const mockContext = (authHeader?: string, initialUser?: any) => {
    const request: any = {
      headers: { authorization: authHeader },
      user: initialUser, // Allow initial user to be set
    };
    return {
      switchToHttp: () => ({
        getRequest: () => request,
      }),
    } as ExecutionContext;
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FlexibleAuthGuard,
        {
          provide: 'AUTH_SERVICE',
          useValue: {
            send: jest.fn(),
          },
        },
        {
          provide: RoleCacheService,
          useValue: {
            getGuestRole: jest.fn().mockReturnValue({ name: 'guest' }),
          },
        },
      ],
    }).compile();

    guard = module.get<FlexibleAuthGuard>(FlexibleAuthGuard);
    authService = module.get<ClientProxy>('AUTH_SERVICE');
    roleCacheService = module.get<RoleCacheService>(RoleCacheService);
  });

  it('should be defined', () => {
    expect(guard).toBeDefined();
  });

  describe('canActivate', () => {
    it('should allow access with a valid JWT token', async () => {
      const user = { userId: 1, role: 'user' };
      // Mock the internal call to AuthGuard('jwt').canActivate
      jest
        .spyOn(AuthGuard('jwt').prototype, 'canActivate')
        .mockImplementationOnce(async (context: ExecutionContext) => {
          const req = context.switchToHttp().getRequest();
          req.user = user; // Manually set the user on the request object
          return user; // Return the user object directly
        });

      const context = mockContext('Bearer valid_jwt_token');
      const result = await guard.canActivate(context);
      expect(result).toBe(true);
      expect(context.switchToHttp().getRequest().user).toEqual(user);
    });

    it('should allow access with valid client credentials token if JWT fails', async () => {
      jest
        .spyOn(AuthGuard('jwt').prototype, 'canActivate')
        .mockImplementationOnce(async () => null); // Simulate JWT failure by returning null
      jest
        .spyOn(authService, 'send')
        .mockReturnValueOnce(of({ active: true, client: 'test_client' }));

      const context = mockContext('Bearer valid_client_token');
      const result = await guard.canActivate(context);
      expect(result).toBe(true);
      expect(context.switchToHttp().getRequest().client).toBe('test_client');
      expect(context.switchToHttp().getRequest().user).toBeUndefined();
    });

    it('puts the account a token acts for in user, the rights staying in the scope', async () => {
      jest
        .spyOn(AuthGuard('jwt').prototype, 'canActivate')
        .mockImplementationOnce(async () => null);
      jest.spyOn(authService, 'send').mockReturnValueOnce(
        of({
          active: true,
          client: 'account-1a2b',
          scope: 'device.create',
          user: { id: 42, role: 'contributor' },
        }),
      );

      const context = mockContext('Bearer account_token');
      await expect(guard.canActivate(context)).resolves.toBe(true);
      const request = context.switchToHttp().getRequest();
      expect(request.user).toEqual({ id: 42, role: 'contributor' });
      expect(request.scope).toBe('device.create');
    });

    it("refuses an application's token for a deleted account", async () => {
      const sessions = { accepts: jest.fn(async () => false) };
      const checked = new FlexibleAuthGuard(authService, roleCacheService, sessions as never);
      jest
        .spyOn(AuthGuard('jwt').prototype, 'canActivate')
        .mockImplementationOnce(async () => null);
      jest.spyOn(authService, 'send').mockReturnValueOnce(
        of({ active: true, client: 'app', scope: 'openid', user: { id: 42, role: 'user' } }),
      );
      const context = mockContext('Bearer app_token');
      await expect(checked.canActivate(context)).rejects.toThrow(UnauthorizedException);
      expect(sessions.accepts).toHaveBeenCalledWith(42);
      expect(context.switchToHttp().getRequest().scope).toBeUndefined();
    });

    it('should assign guest role if no token is provided', async () => {
      const context = mockContext();
      const result = await guard.canActivate(context);
      expect(result).toBe(true);
      expect(context.switchToHttp().getRequest().user).toEqual({
        role: 'guest',
      });
    });

    it('treats an empty bearer as no token', async () => {
      const context = mockContext('Bearer  ');
      await expect(guard.canActivate(context)).resolves.toBe(true);
      expect(authService.send).not.toHaveBeenCalled();
      expect(context.switchToHttp().getRequest().user).toEqual({ role: 'guest' });
    });

    // A guest's 403 never made the site renew an expired session.
    it('answers 401 to a token refused by both JWT and client credentials', async () => {
      jest
        .spyOn(AuthGuard('jwt').prototype, 'canActivate')
        .mockImplementationOnce(async () => null); // Simulate JWT failure
      jest
        .spyOn(authService, 'send')
        .mockReturnValueOnce(of({ active: false })); // Simulate client credentials failure

      const context = mockContext('Bearer invalid_token');
      await expect(guard.canActivate(context)).rejects.toThrow(
        new UnauthorizedException('Invalid or expired token'),
      );
      expect(context.switchToHttp().getRequest().user).toBeUndefined();
    });

    it('answers 401 when the client credentials service throws an error', async () => {
      jest
        .spyOn(AuthGuard('jwt').prototype, 'canActivate')
        .mockImplementationOnce(async () => null); // Simulate JWT failure
      jest
        .spyOn(authService, 'send')
        .mockReturnValueOnce(throwError(() => new Error('Service error'))); // Simulate service error

      const context = mockContext('Bearer token_with_service_error');
      await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
      expect(context.switchToHttp().getRequest().user).toBeUndefined();
    });
  });

  describe('logs', () => {
    let log: jest.SpyInstance;
    let warn: jest.SpyInstance;

    beforeEach(() => {
      log = jest
        .spyOn(Logger.prototype, 'log')
        .mockImplementation(() => undefined);
      warn = jest
        .spyOn(Logger.prototype, 'warn')
        .mockImplementation(() => undefined);
    });

    afterEach(() => jest.restoreAllMocks());

    it('writes nothing for a signed-in user, and never their e-mail', async () => {
      const user = { id: 1, email: 'someone@example.org', role: 'user' };
      jest
        .spyOn(AuthGuard('jwt').prototype, 'canActivate')
        .mockImplementationOnce(async (context: ExecutionContext) => {
          const req = context.switchToHttp().getRequest();
          req.user = guard.handleRequest(null, user, { name: 'jwt' }, context);
          return true;
        });

      await expect(
        guard.canActivate(mockContext('Bearer valid_jwt_token')),
      ).resolves.toBe(true);
      expect(log).not.toHaveBeenCalled();
      expect(warn).not.toHaveBeenCalled();
    });

    it('writes nothing for an OAuth2 token, refused by the JWT strategy first', async () => {
      jest
        .spyOn(AuthGuard('jwt').prototype, 'canActivate')
        .mockImplementationOnce(async () => {
          throw new UnauthorizedException('invalid algorithm');
        });
      jest
        .spyOn(authService, 'send')
        .mockReturnValueOnce(of({ active: true, client: 'test_client' }));

      await expect(
        guard.canActivate(mockContext('Bearer oauth_token')),
      ).resolves.toBe(true);
      expect(log).not.toHaveBeenCalled();
      expect(warn).not.toHaveBeenCalled();
    });

    it('writes nothing for a guest', async () => {
      jest
        .spyOn(AuthGuard('jwt').prototype, 'canActivate')
        .mockImplementationOnce(async (context: ExecutionContext) => {
          const req = context.switchToHttp().getRequest();
          req.user = guard.handleRequest(
            null,
            false,
            new Error('No auth token'),
            context,
          );
          return true;
        });

      await expect(guard.canActivate(mockContext())).resolves.toBe(true);
      expect(log).not.toHaveBeenCalled();
      expect(warn).not.toHaveBeenCalled();
    });

    it('warns of an unexpected authentication failure', async () => {
      jest
        .spyOn(AuthGuard('jwt').prototype, 'canActivate')
        .mockImplementationOnce(async () => {
          throw new Error('strategy unavailable');
        });

      await guard.canActivate(mockContext());
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('strategy unavailable'),
      );
    });
  });

  describe('handleRequest', () => {
    it('should return user if no error and user is provided', () => {
      const user = { userId: 1, role: 'user' };
      const context = mockContext(undefined, user);
      expect(guard.handleRequest(null, user, null, context)).toEqual(user);
    });

    it('should return null if error is present', () => {
      const error = new UnauthorizedException();
      const context = mockContext();
      expect(guard.handleRequest(error, null, null, context)).toBeNull();
    });

    it('should return null if no user and no error', () => {
      const context = mockContext();
      expect(guard.handleRequest(null, null, null, context)).toBeNull();
    });

    // Null would have let an expired token through as a guest.
    it('refuses a token that fails, for canActivate to try it as an application token', () => {
      const context = mockContext('Bearer expired');
      expect(() =>
        guard.handleRequest(null, false, { name: 'TokenExpiredError', message: 'jwt expired' }, context),
      ).toThrow(new UnauthorizedException('jwt expired'));
      expect(() =>
        guard.handleRequest(new UnauthorizedException('Session ended'), false, null, context),
      ).toThrow(new UnauthorizedException('Session ended'));
    });
  });
});
