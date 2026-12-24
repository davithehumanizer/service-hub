import { OauthService } from '../oauth.service';
import { OauthController } from '../oauth.controller';

describe('OauthService retention', () => {
  const query = jest.fn(async (_sql: string) => [{ n: 1 }]);

  beforeEach(() => query.mockClear());

  it('erases with the delay of the policy, counting only in a trial', async () => {
    const run = (dryRun: boolean) =>
      OauthService.prototype.retention.call({ refreshTokenRepository: { manager: { query } } }, dryRun);
    await expect(run(true)).resolves.toEqual({ expiredAuthorizationCodes: 1, expiredApplicationSessions: 1 });
    expect(query.mock.calls[0][0]).toMatch(/^SELECT count/);
    await run(false);
    const [text] = query.mock.calls[2];
    expect(text).toContain(`DELETE FROM oauth_authorization_codes WHERE expires_at < now() - interval '1 day'`);
    expect(query.mock.calls[3][0]).toContain(`DELETE FROM oauth_refresh_tokens WHERE expires_at < now() - interval '1 day'`);
  });

  it('is reached over TCP, counting only unless told otherwise', async () => {
    const retention = jest.fn(async (_dryRun: boolean) => ({}));
    const controller = { oauthService: { retention } };
    await OauthController.prototype.retention.call(controller, {});
    await OauthController.prototype.retention.call(controller, undefined);
    await OauthController.prototype.retention.call(controller, { dryRun: false });
    expect(retention.mock.calls).toEqual([[true], [true], [false]]);
  });
});
