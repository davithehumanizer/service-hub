import { JourneyAccountService } from './journey-account.service';
import { RepairMonitorController } from './repair-monitor.controller';

describe('JourneyAccountService retention', () => {
  const query = jest.fn(async (_sql: string) => [{ n: 1 }]);

  beforeEach(() => query.mockClear());

  it('erases with the delay of the policy, counting only in a trial', async () => {
    const run = (dryRun: boolean) =>
      JourneyAccountService.prototype.retention.call({ journeys: { manager: { query } } }, dryRun);
    await expect(run(true)).resolves.toEqual({ undeclaredGuestJourneys: 1 });
    expect(query.mock.calls[0][0]).toMatch(/^SELECT count/);
    await run(false);
    const [text] = query.mock.calls[1];
    // The status is stored capitalised.
    expect(text).toContain(`DELETE FROM repair_journeys WHERE status = 'Pending' AND "userId" IS NULL AND "tokenExpiresAt" < now()`);
  });

  it('is reached over TCP, counting only unless told otherwise', async () => {
    const retention = jest.fn(async (_dryRun: boolean) => ({}));
    const controller = { journeyAccount: { retention } };
    await RepairMonitorController.prototype.retention.call(controller, {});
    await RepairMonitorController.prototype.retention.call(controller, undefined);
    await RepairMonitorController.prototype.retention.call(controller, { dryRun: false });
    expect(retention.mock.calls).toEqual([[true], [true], [false]]);
  });
});
