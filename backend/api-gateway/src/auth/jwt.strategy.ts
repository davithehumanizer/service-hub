/* eslint-disable @typescript-eslint/no-unsafe-call */
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { SessionCheckService } from 'src/roles/session-check.service';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(private readonly sessions: SessionCheckService) {
    super({
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: process.env.JWT_SECRET,
    });
    console.log(
      'JwtStrategy: JWT_SECRET used:',
      process.env.JWT_SECRET ? '*****' : 'undefined',
    ); // Log JWT_SECRET (masked)
  }

  async validate(payload: any) {
    // Check if this is an OAuth2 client credentials token (has 'sub' and 'scope')
    if (payload.sub && payload.scope && !payload.email) {
      // Return a structure that the FlexibleAuthGuard can recognize
      // We'll set client and scope on the request in the guard
      return {
        clientId: payload.sub,
        scope: payload.scope,
        isOAuth2: true,
      };
    }

    // Otherwise, it's a regular user JWT
    const id = payload.id ?? payload.sub;
    // A deleted account, or one whose sessions ended since: refused as expired.
    if (!(await this.sessions.accepts(id, payload.iat))) {
      throw new UnauthorizedException('Session ended');
    }
    return {
      id,
      email: payload.email,
      role: payload.role,
    };
  }
}
