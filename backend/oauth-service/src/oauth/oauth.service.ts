/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
import { Injectable, Inject, OnModuleInit, Logger } from '@nestjs/common';
import * as jwt from 'jsonwebtoken';
import * as crypto from 'crypto';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, LessThan, In } from 'typeorm';
import { OauthClient } from './oauth.entity';
import { OauthAuthorizationCode } from './oauth-authorization-code.entity';
import { OauthRefreshToken } from './oauth-refresh-token.entity';
import { ClientProxy, RpcException } from '@nestjs/microservices';
import { firstValueFrom } from 'rxjs';
import * as bcrypt from 'bcryptjs';
import { sweep } from '../retention';

// ─── RSA key helpers ────────────────────────────────────────────────────────

function loadPemFromEnv(envVar: string, label: string): string {
  const raw = process.env[envVar];
  if (!raw) {
    throw new Error(`${label} environment variable (${envVar}) is not defined`);
  }
  return Buffer.from(raw, 'base64').toString('utf8');
}

/**
 * Convert an RSA public key PEM to a JWK representation using built-in Node.js
 * crypto — no extra dependency required.
 */
function publicPemToJwk(
  pem: string,
  kid: string,
): Record<string, string | string[]> {
  const keyObject = crypto.createPublicKey(pem);
  const jwk = keyObject.export({ format: 'jwk' }) as Record<string, string>;
  return {
    kty: 'RSA',
    use: 'sig',
    alg: 'RS256',
    kid,
    n: jwk.n,
    e: jwk.e,
  };
}

// ─── PKCE verification ───────────────────────────────────────────────────────

function verifyPkceS256(
  codeVerifier: string,
  storedChallenge: string,
): boolean {
  const digest = crypto
    .createHash('sha256')
    .update(codeVerifier)
    .digest('base64url');
  return digest === storedChallenge;
}

// ─── Claims about a user ─────────────────────────────────────────────────────

/** What OIDC's `email` and `profile` scopes disclose, and nothing without them. */
export function claimsOf(
  user: {
    email?: string;
    isVerified?: boolean;
    profile?: { firstName?: string; lastName?: string } | null;
  },
  scopes: string[],
): Record<string, unknown> {
  const claims: Record<string, unknown> = {};
  if (scopes.includes('email')) {
    claims.email = user.email;
    claims.email_verified = Boolean(user.isVerified);
  }
  const { firstName, lastName } = user.profile ?? {};
  if (scopes.includes('profile') && (firstName || lastName)) {
    claims.name = `${firstName || ''} ${lastName || ''}`.trim();
    claims.given_name = firstName;
    claims.family_name = lastName;
  }
  return claims;
}

// ─── Effective scope for user tokens ─────────────────────────────────────────

/**
 * OIDC scopes that describe the shape of the request rather than an API
 * permission. They are never subject to the user's role.
 */
const PROTOCOL_SCOPES = new Set([
  'openid',
  'profile',
  'email',
  'offline_access',
]);

/**
 * Narrows the scope granted to a user token down to what that user may actually
 * do.
 *
 * A client's registered scopes are a ceiling, not a grant: previously the token
 * carried the client's full scope set regardless of who signed in, so a user
 * with the `user` role who authenticated through a broadly-scoped client
 * received a token bearing that client's admin permissions.
 *
 * @param requestedScope Scope stored on the authorization code / refresh token.
 * @param user The authenticated user, whose role carries their permissions.
 */
function effectiveUserScope(requestedScope: string, user: any): string {
  const requested = (requestedScope || '').split(' ').filter(Boolean);

  const userPermissions: string[] = Array.isArray(user?.role?.permissions)
    ? user.role.permissions.map((p: { name: string }) => p.name)
    : [];

  return requested
    .filter((s) => PROTOCOL_SCOPES.has(s) || userPermissions.includes(s))
    .join(' ');
}

/**
 * The account a token acts for: a user's token from the authorization code
 * flow (`sub` is the user, `email` set), or a client tied to an account
 * (`uid`). The role by its name only, so that the gateway checks the
 * token's scope, not the role's permissions. Undefined for a client acting
 * for itself.
 */
function accountOf(
  decoded: jwt.JwtPayload,
): { id: number; role: string | undefined } | undefined {
  const id = Number(decoded.uid ?? (decoded.email ? decoded.sub : NaN));
  if (!Number.isInteger(id)) return undefined;
  const role = decoded.role;
  return { id, role: typeof role === 'string' ? role : role?.name };
}

// ─── Client secret comparison ────────────────────────────────────────────────

/** Anything produced by bcrypt starts with $2a$, $2b$ or $2y$. */
function looksHashed(stored: string): boolean {
  return /^\$2[aby]\$/.test(stored);
}

/**
 * Compares a presented client secret against the stored one.
 *
 * Accepts both bcrypt hashes and legacy plaintext so the code works before and
 * after `HashOauthClientSecrets` runs — deploying the service and running the
 * migration do not have to be ordered.
 *
 * The plaintext branch uses `timingSafeEqual` so the legacy path does not leak
 * the secret through response timing.
 */
async function verifyClientSecret(
  presented: string,
  stored: string,
): Promise<boolean> {
  if (!presented || !stored) {
    return false;
  }

  if (looksHashed(stored)) {
    return bcrypt.compare(presented, stored);
  }

  const a = Buffer.from(presented);
  const b = Buffer.from(stored);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ─── Service ─────────────────────────────────────────────────────────────────

@Injectable()
export class OauthService implements OnModuleInit {
  private readonly logger = new Logger(OauthService.name);

  private privateKey: string;
  private publicKey: string;
  private kid: string;
  private issuer: string;
  private jwksCache: { keys: Record<string, string | string[]>[] };

  constructor(
    @InjectRepository(OauthClient)
    private readonly clientRepository: Repository<OauthClient>,
    @InjectRepository(OauthAuthorizationCode)
    private readonly authCodeRepository: Repository<OauthAuthorizationCode>,
    @InjectRepository(OauthRefreshToken)
    private readonly refreshTokenRepository: Repository<OauthRefreshToken>,
    @Inject('USER_SERVICE') private readonly userService: ClientProxy,
  ) {}

  onModuleInit(): void {
    this.privateKey = loadPemFromEnv('OAUTH_PRIVATE_KEY', 'RSA private key');
    this.publicKey = loadPemFromEnv('OAUTH_PUBLIC_KEY', 'RSA public key');
    this.kid = process.env.OAUTH_RSA_KID || 'rs256-1';
    this.issuer = process.env.OIDC_ISSUER || 'http://localhost:3000';
    this.jwksCache = { keys: [publicPemToJwk(this.publicKey, this.kid)] };
    this.logger.log(
      `OauthService ready. issuer=${this.issuer} kid=${this.kid}`,
    );
  }

  // ─── Low-level signing ────────────────────────────────────────────────────

  private signOAuth2Token(
    payload: Record<string, unknown>,
    expiresIn: string | number = '1h',
  ): string {
    const options: jwt.SignOptions = {
      algorithm: 'RS256',
      keyid: this.kid,
    };
    // Do not set expiresIn when exp is already explicitly present in the payload
    // (jsonwebtoken rejects the combination)
    if (!('exp' in payload)) {
      options.expiresIn = expiresIn as jwt.SignOptions['expiresIn'];
    }
    return jwt.sign(payload, this.privateKey, options);
  }

  private verifyOAuth2Token(token: string): jwt.JwtPayload {
    return jwt.verify(token, this.publicKey, {
      algorithms: ['RS256'],
    }) as jwt.JwtPayload;
  }

  // ─── Client authentication ────────────────────────────────────────────────

  /**
   * Looks up a client and verifies its secret.
   *
   * Replaces the previous `findOne({ where: { client_id, client_secret } })`,
   * which required the secret to be stored in clear text and compared by the
   * database.
   *
   * @returns The client, or null when the id is unknown or the secret is wrong.
   */
  private async authenticateClient(
    clientId: string,
    clientSecret: string,
  ): Promise<OauthClient | null> {
    const client = await this.clientRepository.findOne({
      where: { client_id: clientId },
    });
    if (!client) {
      return null;
    }
    const ok = await verifyClientSecret(clientSecret, client.client_secret);
    return ok ? client : null;
  }

  // ─── JWKS ─────────────────────────────────────────────────────────────────

  getJwks(): { keys: Record<string, string | string[]>[] } {
    return this.jwksCache;
  }

  // ==========================================
  // Authorization Code Flow Methods
  // ==========================================

  /**
   * Validates an OAuth2 authorization request.
   * Checks client_id, redirect_uri, response_type, and PKCE.
   */
  async validateAuthorizeRequest(data: {
    client_id: string;
    redirect_uri: string;
    response_type: string;
    scope?: string;
    code_challenge?: string;
    code_challenge_method?: string;
  }) {
    if (data.response_type !== 'code') {
      throw new RpcException('Unsupported response_type. Must be "code"');
    }

    if (!data.client_id) {
      throw new RpcException('Missing client_id');
    }

    if (!data.redirect_uri) {
      throw new RpcException('Missing redirect_uri');
    }

    // PKCE validation — required only if code_challenge is provided.
    // Confidential clients (those presenting a client_secret at the token endpoint)
    // are not required to use PKCE; the client_secret already secures the flow.
    // Public clients that send code_challenge must use S256.
    if (data.code_challenge && data.code_challenge_method !== 'S256') {
      throw new RpcException(
        'Unsupported code_challenge_method. Only S256 is supported.',
      );
    }

    const client = await this.clientRepository.findOne({
      where: { client_id: data.client_id },
    });

    if (!client) {
      throw new RpcException('Invalid client_id');
    }

    if (
      !client.redirect_uris ||
      !client.redirect_uris.includes(data.redirect_uri)
    ) {
      throw new RpcException('Invalid redirect_uri');
    }

    // Validate that every requested scope is allowed for this client
    const effectiveScope = data.scope || client.scopes.join(' ');
    if (data.scope) {
      const requestedScopes = data.scope.split(' ').filter(Boolean);
      const invalidScopes = requestedScopes.filter(
        (s) => !client.scopes.includes(s),
      );
      if (invalidScopes.length > 0) {
        throw new RpcException(
          `Requested scope(s) not allowed for this client: ${invalidScopes.join(', ')}`,
        );
      }
    }

    return {
      valid: true,
      client_id: client.client_id,
      redirect_uri: data.redirect_uri,
      scope: effectiveScope,
    };
  }

  /**
   * Creates an authorization code record with PKCE and nonce.
   */
  async generateAuthorizationCode(data: {
    client_id: string;
    user_id: number;
    redirect_uri: string;
    scope?: string;
    code_challenge?: string;
    code_challenge_method?: string;
    nonce?: string;
  }) {
    // Clean up expired codes
    await this.authCodeRepository.delete({ expires_at: LessThan(new Date()) });

    const expiresAt = new Date();
    expiresAt.setMinutes(expiresAt.getMinutes() + 10);

    const authCode = this.authCodeRepository.create({
      client_id: data.client_id,
      user_id: data.user_id,
      redirect_uri: data.redirect_uri,
      scope: data.scope,
      code_challenge: data.code_challenge,
      code_challenge_method: data.code_challenge_method,
      nonce: data.nonce,
      expires_at: expiresAt,
      used: false,
    });

    const saved = await this.authCodeRepository.save(authCode);
    return { code: saved.code };
  }

  /**
   * Exchanges an authorization code for access_token + id_token (if scope
   * contains "openid") + refresh_token.
   */
  async exchangeCodeForToken(data: {
    code: string;
    client_id: string;
    client_secret: string;
    redirect_uri: string;
    code_verifier?: string;
  }) {
    const uuidRegex =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(data.code)) {
      throw new RpcException('Invalid authorization code format');
    }

    const client = await this.authenticateClient(
      data.client_id,
      data.client_secret,
    );
    if (!client) {
      throw new RpcException('Invalid client credentials');
    }

    const authCode = await this.authCodeRepository.findOne({
      where: { code: data.code },
    });
    if (!authCode) {
      throw new RpcException('Invalid authorization code');
    }
    if (authCode.used) {
      throw new RpcException('Authorization code already used');
    }
    if (authCode.expires_at < new Date()) {
      throw new RpcException('Authorization code expired');
    }
    if (authCode.client_id !== data.client_id) {
      throw new RpcException(
        'Authorization code was not issued to this client',
      );
    }
    if (authCode.redirect_uri !== data.redirect_uri) {
      throw new RpcException('Redirect URI mismatch');
    }

    // ── PKCE verification ──────────────────────────────────────────────────
    if (authCode.code_challenge) {
      if (!data.code_verifier) {
        throw new RpcException(
          'Missing code_verifier. PKCE verification required.',
        );
      }
      if (!verifyPkceS256(data.code_verifier, authCode.code_challenge)) {
        throw new RpcException(
          'Invalid code_verifier. PKCE verification failed.',
        );
      }
    }

    // Mark code as used
    authCode.used = true;
    await this.authCodeRepository.save(authCode);

    const user = await firstValueFrom(
      this.userService.send({ cmd: 'find_user_by_id' }, authCode.user_id),
    );
    if (!user) {
      throw new RpcException('User not found');
    }

    const now = Math.floor(Date.now() / 1000);
    const scopes = (authCode.scope || '').split(' ').filter(Boolean);
    // The client's scopes are a ceiling; the user's role decides what is
    // actually granted.
    const grantedScope = effectiveUserScope(authCode.scope, user);

    // ── Access token ───────────────────────────────────────────────────────
    const accessPayload: Record<string, unknown> = {
      jti: crypto.randomUUID(),
      iss: this.issuer,
      sub: String(user.id),
      // The account, without its address: `email` only with that scope.
      uid: user.id,
      aud: data.client_id,
      iat: now,
      role: user.role,
      scope: grantedScope,
      ...(scopes.includes('email') && { email: user.email }),
    };
    const access_token = this.signOAuth2Token(accessPayload, '1h');

    // ── id_token (only when scope includes "openid") ───────────────────────
    let id_token: string | undefined;
    if (scopes.includes('openid')) {
      const idPayload: Record<string, unknown> = {
        jti: crypto.randomUUID(),
        iss: this.issuer,
        sub: String(user.id),
        aud: data.client_id,
        iat: now,
        exp: now + 3600,
        role: user.role,
        ...claimsOf(user, scopes),
      };
      if (authCode.nonce) {
        idPayload.nonce = authCode.nonce;
      }
      id_token = this.signOAuth2Token(idPayload, '1h');
    }

    // ── Refresh token ──────────────────────────────────────────────────────
    const refreshExpiry = new Date();
    refreshExpiry.setDate(refreshExpiry.getDate() + 30);

    const refreshRecord = this.refreshTokenRepository.create({
      token: crypto.randomUUID(),
      client_id: data.client_id,
      user_id: user.id,
      scope: authCode.scope,
      nonce: authCode.nonce,
      expires_at: refreshExpiry,
      used: false,
    });
    await this.refreshTokenRepository.save(refreshRecord);

    const response: Record<string, unknown> = {
      access_token,
      token_type: 'Bearer',
      expires_in: 3600,
      scope: grantedScope,
      refresh_token: refreshRecord.token,
    };
    if (id_token) {
      response.id_token = id_token;
    }
    return response;
  }

  /**
   * Exchanges a refresh_token for a new access_token (+ id_token) and rotates
   * the refresh token (single-use).
   */
  async exchangeRefreshToken(data: {
    refresh_token: string;
    client_id: string;
    client_secret: string;
  }) {
    const client = await this.authenticateClient(
      data.client_id,
      data.client_secret,
    );
    if (!client) {
      throw new RpcException('Invalid client credentials');
    }

    const record = await this.refreshTokenRepository.findOne({
      where: { token: data.refresh_token },
    });
    if (!record) {
      throw new RpcException('Invalid refresh token');
    }
    if (record.used) {
      // Replaying a consumed token means the value leaked. Rejecting this one
      // call is not enough — the copy still in circulation must die too, so the
      // whole set issued to this user for this client is invalidated.
      this.logger.warn(
        `Refresh token replay detected for user ${record.user_id} / client ${record.client_id}; revoking that token set`,
      );
      await this.refreshTokenRepository.update(
        { user_id: record.user_id, client_id: record.client_id, used: false },
        { used: true },
      );
      throw new RpcException('Refresh token already used');
    }
    if (record.expires_at < new Date()) {
      throw new RpcException('Refresh token expired');
    }
    if (record.client_id !== data.client_id) {
      throw new RpcException('Refresh token was not issued to this client');
    }

    // Rotate: mark old token as used
    record.used = true;
    await this.refreshTokenRepository.save(record);

    const user = await firstValueFrom(
      this.userService.send({ cmd: 'find_user_by_id' }, record.user_id),
    );
    if (!user) {
      throw new RpcException('User not found');
    }

    const now = Math.floor(Date.now() / 1000);
    const scopes = (record.scope || '').split(' ').filter(Boolean);
    // Re-evaluated on every refresh, so a role change takes effect at the next
    // token exchange rather than persisting for the life of the refresh token.
    const grantedScope = effectiveUserScope(record.scope, user);

    const accessPayload: Record<string, unknown> = {
      jti: crypto.randomUUID(),
      iss: this.issuer,
      sub: String(user.id),
      // The account, without its address: `email` only with that scope.
      uid: user.id,
      aud: data.client_id,
      iat: now,
      role: user.role,
      scope: grantedScope,
      ...(scopes.includes('email') && { email: user.email }),
    };
    const access_token = this.signOAuth2Token(accessPayload, '1h');

    let id_token: string | undefined;
    if (scopes.includes('openid')) {
      const idPayload: Record<string, unknown> = {
        jti: crypto.randomUUID(),
        iss: this.issuer,
        sub: String(user.id),
        aud: data.client_id,
        iat: now,
        exp: now + 3600,
        role: user.role,
        ...claimsOf(user, scopes),
      };
      if (record.nonce) {
        idPayload.nonce = record.nonce;
      }
      id_token = this.signOAuth2Token(idPayload, '1h');
    }

    // New refresh token
    const refreshExpiry = new Date();
    refreshExpiry.setDate(refreshExpiry.getDate() + 30);

    const newRefresh = this.refreshTokenRepository.create({
      token: crypto.randomUUID(),
      client_id: data.client_id,
      user_id: user.id,
      scope: record.scope,
      nonce: record.nonce,
      expires_at: refreshExpiry,
      used: false,
    });
    await this.refreshTokenRepository.save(newRefresh);

    const response: Record<string, unknown> = {
      access_token,
      token_type: 'Bearer',
      expires_in: 3600,
      scope: grantedScope,
      refresh_token: newRefresh.token,
    };
    if (id_token) {
      response.id_token = id_token;
    }
    return response;
  }

  /**
   * Returns standard OIDC userinfo claims for the given user ID.
   */
  async getUserInfo(
    userId: number,
    scope?: string,
  ): Promise<{ sub: string } & Record<string, unknown>> {
    const user = await firstValueFrom(
      this.userService.send({ cmd: 'find_user_by_id' }, userId),
    );
    if (!user) {
      throw new RpcException('User not found');
    }
    // An application's token tells only what its scope asked; the site's own
    // session, which has none, tells everything.
    const scopes =
      scope === undefined ? ['email', 'profile'] : scope.split(' ').filter(Boolean);
    return {
      sub: String(user.id),
      role: user.role,
      ...claimsOf(user, scopes),
    };
  }

  // ==========================================
  // Token endpoint router
  // ==========================================

  async generateToken(data: {
    client_id: string;
    client_secret: string;
    grant_type: string;
    code?: string;
    redirect_uri?: string;
    code_verifier?: string;
    refresh_token?: string;
  }) {
    if (data.grant_type === 'authorization_code') {
      if (!data.code || !data.redirect_uri) {
        throw new RpcException(
          'Missing code or redirect_uri for authorization_code grant',
        );
      }
      return this.exchangeCodeForToken({
        code: data.code,
        client_id: data.client_id,
        client_secret: data.client_secret,
        redirect_uri: data.redirect_uri,
        code_verifier: data.code_verifier,
      });
    }

    if (data.grant_type === 'refresh_token') {
      if (!data.refresh_token) {
        throw new RpcException('Missing refresh_token for refresh_token grant');
      }
      return this.exchangeRefreshToken({
        refresh_token: data.refresh_token,
        client_id: data.client_id,
        client_secret: data.client_secret,
      });
    }

    if (data.grant_type === 'client_credentials') {
      if (!data.client_id || !data.client_secret) {
        throw new RpcException('Missing client credentials');
      }
      const client = await this.authenticateClient(
        data.client_id,
        data.client_secret,
      );
      if (!client) {
        throw new RpcException('Invalid client credentials');
      }

      // A client tied to an account acts for it: the rights it still holds,
      // and its id and role in the token for the gateway to mark creations.
      const account = client.user_id
        ? await firstValueFrom(
            this.userService.send({ cmd: 'find_user_by_id' }, client.user_id),
          )
        : null;
      if (client.user_id && !account) {
        throw new RpcException('Invalid client credentials');
      }
      const scope = account
        ? effectiveUserScope(client.scopes.join(' '), account)
        : client.scopes.join(' ');
      if (account && !scope) {
        throw new RpcException('No scope left to the account of this client');
      }

      const now = Math.floor(Date.now() / 1000);
      const payload: Record<string, unknown> = {
        jti: crypto.randomUUID(),
        iss: this.issuer,
        sub: client.client_id,
        aud: client.client_id,
        iat: now,
        scope,
        ...(account && { uid: account.id, role: account.role?.name }),
      };
      const access_token = this.signOAuth2Token(payload, '1h');
      return {
        access_token,
        token_type: 'Bearer',
        expires_in: 3600,
        scope,
        permissions: scope.split(' ').filter(Boolean),
      };
    }

    throw new RpcException('Unsupported grant_type');
  }

  // ==========================================
  // Token validation (introspection-style)
  // ==========================================

  validateToken(token: string) {
    try {
      const decoded = this.verifyOAuth2Token(token);
      return {
        active: true,
        client: decoded.sub,
        scope: decoded.scope as string | undefined,
        user: accountOf(decoded),
        iss: decoded.iss,
        aud: decoded.aud,
        exp: decoded.exp,
      };
    } catch {
      return { active: false };
    }
  }

  // ==========================================
  // Clients acting for an account
  // ==========================================

  /** The client of an account, without its secret; null if it has none. */
  async getAccountClient(userId: number) {
    const client = await this.clientRepository.findOne({
      where: { user_id: userId },
    });
    return client
      ? { client_id: client.client_id, created_at: client.created_at }
      : null;
  }

  /**
   * Creates the client of an account, with the permissions of its role as
   * ceiling. The secret is returned here only: it is stored hashed.
   */
  async createAccountClient(userId: number) {
    const account = await firstValueFrom(
      this.userService.send({ cmd: 'find_user_by_id' }, userId),
    );
    if (!account) {
      throw new RpcException('User not found');
    }
    if (await this.clientRepository.findOne({ where: { user_id: userId } })) {
      throw new RpcException('This account already has a client');
    }
    const client_secret = crypto.randomBytes(32).toString('base64url');
    const saved = await this.clientRepository.save(
      this.clientRepository.create({
        client_id: `account-${crypto.randomBytes(8).toString('hex')}`,
        client_secret: await bcrypt.hash(client_secret, 10),
        scopes: (account.role?.permissions ?? []).map(
          (p: { name: string }) => p.name,
        ),
        user_id: userId,
      }),
    );
    return {
      client_id: saved.client_id,
      client_secret,
      created_at: saved.created_at,
    };
  }

  /** Deletes the clients of these accounts; a token already issued runs out within the hour. */
  async deleteAccountClients(userIds: number[]) {
    if (!userIds?.length) return { deleted: 0 };
    const result = await this.clientRepository.delete({ user_id: In(userIds) });
    return { deleted: result.affected ?? 0 };
  }

  // ==========================================
  // Applications a user signed in to
  // ==========================================

  /** Those that can still renew a token for the user, newest first. */
  async userApps(userId: number): Promise<
    { clientId: string; scope: string | null; since: Date; lastUsed: Date }[]
  > {
    return this.refreshTokenRepository.query(
      `SELECT client_id AS "clientId", min(created_at) AS since, max(created_at) AS "lastUsed",
              (array_agg(scope ORDER BY created_at DESC))[1] AS scope
         FROM oauth_refresh_tokens
        WHERE user_id = $1
        GROUP BY client_id
       HAVING bool_or(NOT used AND expires_at > now())
        ORDER BY "lastUsed" DESC`,
      [userId],
    );
  }

  /** An application loses the user: a token already issued lasts its hour. */
  async revokeUserApp(userId: number, clientId: string): Promise<{ revoked: boolean }> {
    const tokens = await this.refreshTokenRepository.delete({
      user_id: userId,
      client_id: clientId,
    });
    await this.authCodeRepository.delete({ user_id: userId, client_id: clientId });
    return { revoked: (tokens.affected ?? 0) > 0 };
  }

  /** A deleted account: its applications, its codes and its API access. */
  /** Expired codes and sessions of applications, a day after they ran out. */
  retention(dryRun: boolean) {
    return sweep(
      this.refreshTokenRepository.manager,
      {
        expiredAuthorizationCodes: {
          table: 'oauth_authorization_codes',
          where: `expires_at < now() - interval '1 day'`,
        },
        expiredApplicationSessions: {
          table: 'oauth_refresh_tokens',
          where: `expires_at < now() - interval '1 day'`,
        },
      },
      dryRun,
    );
  }

  async forgetUser(userId: number): Promise<{ success: true }> {
    await this.refreshTokenRepository.delete({ user_id: userId });
    await this.authCodeRepository.delete({ user_id: userId });
    await this.clientRepository.delete({ user_id: userId });
    return { success: true };
  }

  /** What this service holds about the account, for its owner. */
  async exportUser(userId: number) {
    const access = await this.getAccountClient(userId);
    return { connectedApps: await this.userApps(userId), apiAccess: access };
  }

  // ==========================================
  // Social login (session tokens remain HS256)
  // ==========================================

  async socialLogin(user: any) {
    if (!user || !user.email) {
      throw new RpcException('No user email from social provider');
    }

    let existingUser = await firstValueFrom(
      this.userService.send({ cmd: 'find_user_by_email' }, user.email),
    );

    if (!existingUser) {
      const hashedPassword = await bcrypt.hash(
        Math.random().toString(36).slice(-8),
        10,
      );
      existingUser = await firstValueFrom(
        this.userService.send(
          { cmd: 'create_user' },
          {
            email: user.email,
            password: hashedPassword,
            firstName: user.firstName,
            lastName: user.lastName,
          },
        ),
      );
    }

    // Social-login tokens are user-session tokens (HS256, handled by jwt.strategy).
    const jwtSecret = process.env.JWT_SECRET;
    if (!jwtSecret) {
      throw new Error('JWT_SECRET environment variable is not defined');
    }
    const payload = { email: existingUser.email, sub: existingUser.id };
    const access_token = jwt.sign(payload, jwtSecret, { expiresIn: '1h' });

    return {
      access_token,
      token_type: 'Bearer',
      expires_in: 3600,
      user: { id: existingUser.id, email: existingUser.email },
    };
  }
}
