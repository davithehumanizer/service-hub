import { AccountDataService } from '../account-data.service';
import { AccountDataController } from '../account-data.controller';

describe('AccountDataService retention', () => {
  const query = jest.fn(async (_sql: string) => [{ n: 1 }]);

  beforeEach(() => query.mockClear());

  it('erases with the delay of the policy, counting only in a trial', async () => {
    const run = (dryRun: boolean) =>
      AccountDataService.prototype.retention.call({ ownerships: { manager: { query } } }, dryRun);
    await expect(run(true)).resolves.toEqual({ finishedTransferAddresses: 1 });
    expect(query.mock.calls[0][0]).toMatch(/^SELECT count/);
    await run(false);
    const [text] = query.mock.calls[1];
    expect(text).toContain('UPDATE device_transfers SET "toEmail" = NULL');
    expect(text).toContain(`ELSE COALESCE("resolvedAt", "expiresAt") END)`);
    expect(text).toContain(`< now() - interval '30 days'`);
  });

  it('is reached over TCP, counting only unless told otherwise', async () => {
    const retention = jest.fn(async (_dryRun: boolean) => ({}));
    const controller = { data: { retention } };
    await AccountDataController.prototype.retention.call(controller, {});
    await AccountDataController.prototype.retention.call(controller, undefined);
    await AccountDataController.prototype.retention.call(controller, { dryRun: false });
    expect(retention.mock.calls).toEqual([[true], [true], [false]]);
  });
});
