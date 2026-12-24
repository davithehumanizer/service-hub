import { TutorialSubscriptionService } from '../tutorial-subscription.service';
import { TutorialSubscriptionController } from '../tutorial-subscription.controller';

describe('TutorialSubscriptionService retention', () => {
  const query = jest.fn(async (_sql: string) => [{ n: 1 }]);

  beforeEach(() => query.mockClear());

  it('erases with the delay of the policy, counting only in a trial', async () => {
    const run = (dryRun: boolean) =>
      TutorialSubscriptionService.prototype.retention.call({ tutorialSubscriptionRepo: { manager: { query } } }, dryRun);
    await expect(run(true)).resolves.toEqual({ tutorialAlerts: 1 });
    expect(query.mock.calls[0][0]).toMatch(/^SELECT count/);
    await run(false);
    const [text] = query.mock.calls[1];
    expect(text).toContain(`DELETE FROM tutorial_subscriptions WHERE "createdAt" < now() - interval '12 months'`);
  });

  it('is reached over TCP, counting only unless told otherwise', async () => {
    const retention = jest.fn(async (_dryRun: boolean) => ({}));
    const controller = { tutorialSubscriptionService: { retention } };
    await TutorialSubscriptionController.prototype.retention.call(controller, {});
    await TutorialSubscriptionController.prototype.retention.call(controller, undefined);
    await TutorialSubscriptionController.prototype.retention.call(controller, { dryRun: false });
    expect(retention.mock.calls).toEqual([[true], [true], [false]]);
  });
});
