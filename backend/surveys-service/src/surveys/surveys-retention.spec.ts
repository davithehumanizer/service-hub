import { SurveysService } from './surveys.service';
import { SurveysController } from './surveys.controller';

describe('SurveysService retention', () => {
  const query = jest.fn(async (_sql: string) => [{ n: 1 }]);

  beforeEach(() => query.mockClear());

  it('erases with the delay of the policy, counting only in a trial', async () => {
    const run = (dryRun: boolean) =>
      SurveysService.prototype.retention.call({ responseRepository: { manager: { query } } }, dryRun);
    await expect(run(true)).resolves.toEqual({ linkedSurveyResponses: 1 });
    expect(query.mock.calls[0][0]).toMatch(/^SELECT count/);
    await run(false);
    const [text] = query.mock.calls[1];
    expect(text).toContain('UPDATE survey_response SET "userId" = NULL, "sessionId" = NULL, "traceId" = NULL');
  });

  it('is reached over TCP, counting only unless told otherwise', async () => {
    const retention = jest.fn(async (_dryRun: boolean) => ({}));
    const controller = { surveysService: { retention } };
    await SurveysController.prototype.retention.call(controller, {});
    await SurveysController.prototype.retention.call(controller, undefined);
    await SurveysController.prototype.retention.call(controller, { dryRun: false });
    expect(retention.mock.calls).toEqual([[true], [true], [false]]);
  });
});
