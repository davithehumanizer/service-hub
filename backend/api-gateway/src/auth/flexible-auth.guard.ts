/* eslint-disable @typescript-eslint/no-unsafe-return */

/* eslint-disable @typescript-eslint/no-unsafe-call */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */

import {
  Injectable,
  ExecutionContext,
  UnauthorizedException,
  Inject,
  Logger,
  Optional,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ClientProxy } from '@nestjs/microservices';
import { firstValueFrom, from } from 'rxjs';
import { RoleCacheService } from 'src/roles/role-cache.service';
import { SessionCheckService } from 'src/roles/session-check.service';

@Injectable()
export class FlexibleAuthGuard extends AuthGuard(['jwt']) {
  private readonly logger = new Logger(FlexibleAuthGuard.name);

  constructor(
    @Inject('AUTH_SERVICE') private readonly authService: ClientProxy,
    private roleCacheService: RoleCacheService,
    // Optional only for the tests that build this guard by hand.
    @Optional() private readonly sessions?: SessionCheckService,
  ) {
    super();
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();

    // 1. Try Passport's default authentication (JWT, Google, Facebook sessions)
    try {
      // This will call handleRequest on success
      const passportResult = await firstValueFrom(
        from(super.canActivate(context) as any),
      ); // Ensure it's an Observable
      if (passportResult) {
        return true;
      }
    } catch (error) {
      // A token that is not ours (an OAuth2 one) is refused here on every
      // API call: only an unexpected failure is worth a line.
      if (!(error instanceof UnauthorizedException)) {
        this.logger.warn(`Passport authentication failed: ${error.message}.`);
      }
    }

    // 2. If Passport fails, try Client Credentials for Bearer tokens
    const authHeader =
      request.headers['authorization'] || request.headers['Authorization'];
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.replace('Bearer ', '');
      try {
        const result = await firstValueFrom(
          this.authService.send({ cmd: 'validate_token' }, { token }),
        );

        // An application's token for a deleted account: refused before it expires.
        const gone =
          result?.user && this.sessions
            ? !(await this.sessions.accepts(result.user.id))
            : false;
        if (result && result.active && !gone) {
          request.client = result.client;
          request.scope = result.scope;
          // A token acting for an account: the account authors what it
          // creates; its role comes by name, so rights stay the scope's.
          if (result.user) {
            request.user = result.user;
          }
          return true;
        }
      } catch (e) {
        this.logger.warn(`Client credentials validation failed: ${e.message}.`);
      }
    }

    // 3. If all else fails, assign guest role and allow access
    const guestRole = await this.roleCacheService.getGuestRole();
    if (!guestRole) {
      this.logger.error('Guest role not found. Cannot assign guest role.');
      throw new UnauthorizedException('Guest role not found');
    }

    // Assign a minimal guest user object
    request.user = { role: guestRole.name };
    return true;
  }

  // handleRequest is called by Passport AFTER a strategy (e.g., jwt, google) succeeds.
  handleRequest(err, user, info, context) {
    const request = context.switchToHttp().getRequest();

    if (err || !user) {
      // If there's an error in 'err' or 'info' (e.g., JsonWebTokenError), re-throw it.
      if (err) {
        return null;
      }
      if (
        info &&
        typeof info === 'object' &&
        info.name === 'JsonWebTokenError'
      ) {
        throw new UnauthorizedException(info.message); // Re-throw the JWT error
      }

      // If no user, but no error, return null to allow fallback.
      return null;
    }

    // If authentication was successful, Passport gives us the user object.
    // Check if it's an OAuth2 token or a regular user token
    if (user.isOAuth2) {
      // For OAuth2 tokens, set client and scope on the request
      request.client = { id: user.clientId };
      request.scope = user.scope;
      // Don't set request.user for OAuth2 tokens
      return user; // Return the user object so Passport knows auth succeeded
    }

    // For regular user tokens, Passport will attach the user to request.user
    return user;
  }
}
