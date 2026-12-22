import { Inject, Injectable, Logger } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { firstValueFrom, timeout } from 'rxjs';

/** How long what user-management said of an account's sessions is trusted. */
const TTL_MS = 60_000;
const ASK_TIMEOUT_MS = 3000;

type Sessions = { exists: boolean; validAfter: number | null };

/**
 * Whether a token's account still accepts it. A deleted account's tokens, and
 * those issued before its sessions were ended, are refused before they expire.
 */
@Injectable()
export class SessionCheckService {
  private readonly logger = new Logger(SessionCheckService.name);
  private readonly known = new Map<number, { sessions: Sessions; until: number }>();

  constructor(@Inject('USER_SERVICE') private readonly users: ClientProxy) {}

  /** `issuedAt` in seconds, as in a JWT; without it, only that the account exists. */
  async accepts(userId: unknown, issuedAt?: number): Promise<boolean> {
    const id = Number(userId);
    if (!Number.isInteger(id)) return true;
    const sessions = await this.sessionsOf(id);
    // user-management unreachable: the token's own expiry still applies.
    if (!sessions) return true;
    if (!sessions.exists) return false;
    if (issuedAt === undefined || sessions.validAfter === null) return true;
    return issuedAt >= sessions.validAfter;
  }

  /** This gateway just ended the account's sessions: read again next time. */
  forget(userId: number): void {
    this.known.delete(userId);
  }

  private async sessionsOf(id: number): Promise<Sessions | null> {
    const cached = this.known.get(id);
    if (cached && cached.until > Date.now()) return cached.sessions;
    try {
      const sessions = await firstValueFrom(
        this.users
          .send<Sessions>({ cmd: 'account_sessions' }, { userId: id })
          .pipe(timeout(ASK_TIMEOUT_MS)),
      );
      this.known.set(id, { sessions, until: Date.now() + TTL_MS });
      return sessions;
    } catch (error) {
      this.logger.warn(`Sessions of account ${id} not checked: ${error?.message}`);
      return null;
    }
  }
}
