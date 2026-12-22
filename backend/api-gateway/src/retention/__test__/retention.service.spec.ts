import { Logger } from '@nestjs/common';
import { of, throwError } from 'rxjs';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { RetentionService } from '../retention.service';
import { RetentionController } from '../retention.controller';
import { RetentionRunDto } from '../retention.dto';

const client = (answer: (cmd: string, payload: any) => unknown) => ({
  send: jest.fn(({ cmd }: { cmd: string }, payload: unknown) => {
    const value = answer(cmd, payload);
    return value instanceof Error ? throwError(() => value) : of(value);
  }),
});

describe('RetentionService', () => {
  let users: ReturnType<typeof client>;
  let others: ReturnType<typeof client>[];
  let deletion: { delete: jest.Mock };
  let env: Record<string, string>;
  let uploads: string;
  let service: RetentionService;
  const due = [
    { userId: 3, email: 'a@example.org', reason: 'unconfirmed' },
    { userId: 4, email: 'b@example.org', reason: 'inactive' },
  ];

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    uploads = fs.mkdtempSync(path.join(os.tmpdir(), 'retention-'));
    users = client((cmd) => (cmd === 'retention_due_accounts' ? due : { expiredSessions: 2 }));
    others = Array.from({ length: 6 }, () => client(() => ({ rows: 1 })));
    deletion = { delete: jest.fn(async () => ({ filesLeft: 0 })) };
    env = { STORAGE_PROVIDER: 'local', LOCAL_STORAGE_PATH: uploads };
    service = build();
  });

  afterEach(() => fs.rmSync(uploads, { recursive: true, force: true }));

  const build = () => {
    const [auth, ownership, repairMonitor, notifications, repairers, surveys] = others;
    return new RetentionService(
      users as never,
      auth as never,
      ownership as never,
      repairMonitor as never,
      notifications as never,
      repairers as never,
      surveys as never,
      deletion as never,
      { get: (key: string, fallback?: string) => env[key] ?? fallback } as never,
    );
  };

  const photo = (name: string) => {
    fs.mkdirSync(path.join(uploads, 'identification', 'x'), { recursive: true });
    fs.writeFileSync(path.join(uploads, 'identification', 'x', name), 'jpg');
  };

  it('in a trial, asks every service to count and deletes nothing', async () => {
    photo('1.jpg');
    const report = await service.run(true);
    expect(report).toEqual({
      dryRun: true,
      erased: {
        accounts: { expiredSessions: 2 },
        applications: { rows: 1 },
        devices: { rows: 1 },
        'repair journeys': { rows: 1 },
        'tutorial alerts': { rows: 1 },
        repairers: { rows: 1 },
        surveys: { rows: 1 },
      },
      accounts: { unconfirmed: 1, inactive: 1, deleted: 0, failed: 0 },
      identificationPhotos: 1,
      failed: [],
    });
    for (const c of [users, ...others]) {
      expect(c.send).toHaveBeenCalledWith({ cmd: 'retention_purge' }, { dryRun: true });
    }
    expect(deletion.delete).not.toHaveBeenCalled();
    expect(fs.existsSync(path.join(uploads, 'identification'))).toBe(true);
  });

  it('erases for real, deletes the accounts due, and goes on past a failure', async () => {
    photo('1.jpg');
    photo('2.jpg');
    others[5] = client(() => new Error('down'));
    service = build();
    deletion.delete.mockRejectedValueOnce(new Error('Deletion stopped at catalogue'));
    const report = await service.run(false);
    expect(report.failed).toEqual(['surveys']);
    expect(report.accounts).toEqual({ unconfirmed: 1, inactive: 1, deleted: 1, failed: 1 });
    expect(deletion.delete.mock.calls).toEqual([[3, 'a@example.org'], [4, 'b@example.org']]);
    expect(report.identificationPhotos).toBe(2);
    expect(fs.existsSync(path.join(uploads, 'identification'))).toBe(false);
    // The summary names no one.
    const logged = JSON.stringify((Logger.prototype.log as jest.Mock).mock.calls);
    expect(logged).not.toContain('example.org');
  });

  it('keeps the photos where storage is not local, and survives a missing list', async () => {
    env.STORAGE_PROVIDER = 's3';
    photo('1.jpg');
    users = client((cmd) => (cmd === 'retention_due_accounts' ? new Error('down') : {}));
    service = build();
    const report = await service.run(false);
    expect(report.identificationPhotos).toBe(0);
    expect(report.failed).toEqual(['due accounts']);
    expect(fs.existsSync(path.join(uploads, 'identification'))).toBe(true);
  });

  it('counts nothing when the folder is gone', async () => {
    await expect(service.run(false)).resolves.toMatchObject({ identificationPhotos: 0 });
  });

  it('runs one at a time', async () => {
    let release: () => void = () => undefined;
    deletion.delete.mockImplementationOnce(() => new Promise((resolve) => (release = () => resolve({ filesLeft: 0 }))));
    const first = service.run(false);
    await new Promise((resolve) => setImmediate(resolve));
    await expect(service.run(true)).rejects.toMatchObject({ status: 409 });
    release();
    await first;
    await expect(service.run(true)).resolves.toBeDefined();
  });

  it('every night, counts only unless deletion is switched on', async () => {
    const run = jest.spyOn(service, 'run').mockResolvedValue({} as never);
    await service.nightly();
    env.RETENTION_DELETE = 'true';
    await service.nightly();
    run.mockRejectedValueOnce(new Error('RETENTION_RUNNING'));
    await expect(service.nightly()).resolves.toBeUndefined();
    expect(run.mock.calls).toEqual([[true], [false], [false]]);
  });
});

describe('RetentionController', () => {
  it('counts only unless told otherwise, and checks what it is sent', async () => {
    const run = jest.fn(async () => ({}));
    const controller = new RetentionController({ run } as never);
    await controller.run({});
    await controller.run({ dryRun: false });
    expect(run.mock.calls).toEqual([[true], [false]]);
    expect(await validate(plainToInstance(RetentionRunDto, { dryRun: 'no' }))).toHaveLength(1);
  });
});
