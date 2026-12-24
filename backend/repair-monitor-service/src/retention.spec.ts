import { sweep } from './retention';

describe('sweep', () => {
  it('counts what a rule matches in a trial, and erases or empties it otherwise', async () => {
    const query = jest.fn(async (_sql: string) => [{ n: 3 }]);
    const rules = { gone: { table: 't', where: 'a < 1' }, emptied: { table: 't', set: 'b = NULL', where: 'a < 1' } };
    await expect(sweep({ query } as never, rules, true)).resolves.toEqual({ gone: 3, emptied: 3 });
    await sweep({ query } as never, rules, false);
    expect(query.mock.calls.map(([text]) => text)).toEqual([
      'SELECT count(*)::int AS n FROM t WHERE a < 1',
      'SELECT count(*)::int AS n FROM t WHERE a < 1',
      'WITH done AS (DELETE FROM t WHERE a < 1 RETURNING 1) SELECT count(*)::int AS n FROM done',
      'WITH done AS (UPDATE t SET b = NULL WHERE a < 1 RETURNING 1) SELECT count(*)::int AS n FROM done',
    ]);
  });
});
