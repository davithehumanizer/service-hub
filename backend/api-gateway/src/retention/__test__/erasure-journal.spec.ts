import { Logger } from '@nestjs/common';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ErasureJournal } from '../erasure-journal';

describe('ErasureJournal', () => {
  let dir: string;
  let file: string;
  let journal: ErasureJournal;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erasures-'));
    file = path.join(dir, 'erasures', 'erasures.jsonl');
    journal = new ErasureJournal({ get: () => file } as never);
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('keeps each erasure on a line of its own, in its folder, made if missing', async () => {
    await Promise.all([
      journal.record({ account: 7, created: '2026-01-02T03:04:05.000Z' }),
      journal.record({ repairer: 'r1' }),
    ]);
    const erasures = await journal.recent(false);
    expect(erasures).toEqual([
      { at: expect.any(String), account: 7, created: '2026-01-02T03:04:05.000Z' },
      { at: expect.any(String), repairer: 'r1' },
    ]);
    expect(Date.now() - Date.parse(erasures[0].at)).toBeLessThan(60_000);
  });

  it('has nothing to say before the first erasure', async () => {
    await expect(journal.recent(true)).resolves.toEqual([]);
    expect(fs.existsSync(file)).toBe(false);
  });

  it('does not fail an erasure it cannot record, and says so', async () => {
    const error = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    // A file where its folder should be.
    fs.writeFileSync(path.join(dir, 'erasures'), '');
    await expect(journal.record({ repairer: 'r1' })).resolves.toBeUndefined();
    expect(error).toHaveBeenCalledWith(expect.stringContaining('Erasure not recorded'), expect.anything());
    error.mockRestore();
  });

  it('takes the path from the configuration, the volume by default', () => {
    const get = jest.fn((_key: string, fallback: string) => fallback);
    new ErasureJournal({ get } as never);
    expect(get).toHaveBeenCalledWith('ERASURE_JOURNAL_PATH', '/app/erasures/erasures.jsonl');
  });
});
