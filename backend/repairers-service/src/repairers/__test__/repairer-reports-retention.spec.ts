import { RepairerReportsService } from '../services/repairer-reports.service';
import { RepairersController } from '../repairers.controller';

describe('RepairerReportsService retention', () => {
  const query = jest.fn(async (_sql: string) => [{ n: 1 }]);

  beforeEach(() => query.mockClear());

  it('erases with the delay of the policy, counting only in a trial', async () => {
    const run = (dryRun: boolean) =>
      RepairerReportsService.prototype.retention.call({ repairerReportRepository: { manager: { query } } }, dryRun);
    await expect(run(true)).resolves.toEqual({ handledRepairerReports: 1 });
    expect(query.mock.calls[0][0]).toMatch(/^SELECT count/);
    await run(false);
    const [text] = query.mock.calls[1];
    expect(text).toContain(`DELETE FROM repairer_reports WHERE status IN ('reviewed', 'dismissed') AND "reviewedAt" < now() - interval '12 months'`);
  });

  it('is reached over TCP, counting only unless told otherwise', async () => {
    const retention = jest.fn(async (_dryRun: boolean) => ({}));
    const controller = { repairerReportsService: { retention }, claims: { retention } };
    await RepairersController.prototype.retention.call(controller, {});
    await RepairersController.prototype.retention.call(controller, undefined);
    await RepairersController.prototype.retention.call(controller, { dryRun: false });
    // Reports, then the links of "this is my business".
    expect(retention.mock.calls).toEqual([[true], [true], [true], [true], [false], [false]]);
  });
});
