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
import { ErasureJournal } from '../erasure-journal';
import type Sharp from 'sharp';

const sharp: typeof Sharp = require('sharp');

const PIXEL = { create: { width: 2, height: 1, channels: 3 as const, background: '#336699' } };
const jpegWithPosition = () =>
  sharp(PIXEL)
    .jpeg()
    .withExif({ IFD0: { Make: 'Phone' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '50/1 51/1 0/1' } })
    .toBuffer();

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
  let formerEmails: { carry: jest.Mock };
  let files: { finish: jest.Mock; delete: jest.Mock };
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
    formerEmails = { carry: jest.fn(async () => undefined) };
    files = { finish: jest.fn(async () => ({ filesLeft: 0 })), delete: jest.fn(async () => ({ filesLeft: 0 })) };
    env = {
      STORAGE_PROVIDER: 'local',
      LOCAL_STORAGE_PATH: uploads,
      ERASURE_JOURNAL_PATH: path.join(uploads, 'erasures', 'erasures.jsonl'),
    };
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
      new ErasureJournal({ get: (key: string, fallback?: string) => env[key] ?? fallback } as never),
      formerEmails as never,
      files as never,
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
      erasuresRedone: 0,
      identificationPhotos: 1,
      photosWithMetadata: 0,
      failed: [],
    });
    for (const c of [users, ...others]) {
      expect(c.send).toHaveBeenCalledWith({ cmd: 'retention_purge' }, { dryRun: true });
    }
    expect(deletion.delete).not.toHaveBeenCalled();
    expect(formerEmails.carry).not.toHaveBeenCalled();
    expect(files.finish).not.toHaveBeenCalled();
    expect(fs.existsSync(path.join(uploads, 'identification'))).toBe(true);
  });

  it('says what it could not finish, and goes on', async () => {
    formerEmails.carry.mockRejectedValueOnce(new Error('down'));
    files.finish.mockResolvedValueOnce({ filesLeft: 2 });
    await expect(service.run(false)).resolves.toMatchObject({
      accounts: { deleted: 2 },
      failed: ['changes of address', 'deleted files'],
    });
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

  describe('after a dump was restored', () => {
    const DAY = 24 * 60 * 60 * 1000;
    const created = '2026-01-02T03:04:05.000Z';
    const line = (ago: number, erasure: object) =>
      JSON.stringify({ at: new Date(Date.now() - ago).toISOString(), ...erasure });
    let journal: string;

    beforeEach(() => {
      journal = env.ERASURE_JOURNAL_PATH;
      fs.mkdirSync(path.dirname(journal), { recursive: true });
      fs.writeFileSync(
        journal,
        [
          line(DAY, { account: 3, created }),
          // Another account was given number 5 since.
          line(DAY, { account: 5, created }),
          line(DAY, { repairer: 'r1' }),
          line(DAY, { repairer: 'gone' }),
          // Older than any dump kept.
          line(40 * DAY, { account: 9, created }),
          'not json',
        ].join('\n') + '\n',
      );
      users = client((cmd, id) => {
        if (cmd !== 'find_user_by_id') return cmd === 'retention_due_accounts' ? [] : {};
        if (id === 3) return { id: 3, email: 'back@example.org', created_at: created };
        if (id === 5) return { id: 5, email: 'new@example.org', created_at: '2026-12-01T00:00:00.000Z' };
        return null;
      });
      others[4] = client((cmd, payload) => {
        if (cmd === 'get_repairer') {
          return payload.id === 'r1' ? { repairer_id: 'r1' } : new Error('Repairer with id gone not found');
        }
        return { rows: 0 };
      });
      service = build();
    });

    it('counts in a trial what is back, and changes nothing', async () => {
      await expect(service.run(true)).resolves.toMatchObject({ erasuresRedone: 2, failed: [] });
      expect(deletion.delete).not.toHaveBeenCalled();
      expect(others[4].send).not.toHaveBeenCalledWith({ cmd: 'delete_repairer' }, expect.anything());
      expect(fs.readFileSync(journal, 'utf8').split('\n').filter(Boolean)).toHaveLength(6);
      // Seen whatever its state, as an administrator would.
      expect(others[4].send).toHaveBeenCalledWith(
        { cmd: 'get_repairer' },
        { id: 'r1', viewer: { created_by: null, is_demo: false, admin: true } },
      );
    });

    it('erases it again, and lets the oldest lines go', async () => {
      await expect(service.run(false)).resolves.toMatchObject({ erasuresRedone: 2, failed: [] });
      expect(deletion.delete.mock.calls).toEqual([[3, 'back@example.org']]);
      expect(others[4].send).toHaveBeenCalledWith({ cmd: 'delete_repairer' }, { id: 'r1', exclude: true });
      const left = fs.readFileSync(journal, 'utf8').split('\n').filter(Boolean);
      expect(left).toHaveLength(4);
      expect(left.join()).not.toContain('"account":9');
    });

    it('every night, even while expired data is only counted', async () => {
      await service.nightly();
      expect(deletion.delete.mock.calls).toEqual([[3, 'back@example.org']]);
      expect(others[4].send).toHaveBeenCalledWith({ cmd: 'delete_repairer' }, { id: 'r1', exclude: true });
      expect(others[4].send).toHaveBeenCalledWith({ cmd: 'retention_purge' }, { dryRun: true });
      expect(formerEmails.carry).toHaveBeenCalledWith();
      expect(files.finish).toHaveBeenCalledTimes(1);
    });

    it('does not take a service that is down for a page that is gone', async () => {
      others[4] = client((cmd) => (cmd === 'get_repairer' ? new Error('connect ECONNREFUSED') : { rows: 0 }));
      service = build();
      await expect(service.run(false)).resolves.toMatchObject({ erasuresRedone: 1, failed: ['erasures'] });
    });

    it('erases again the devices and the journeys, with their files', async () => {
      fs.writeFileSync(
        journal,
        [{ device: 'd1' }, { device: 'gone' }, { journey: 'j1' }, { journey: 'gone' }]
          .map((erasure) => `${line(DAY, erasure)}\n`)
          .join(''),
      );
      others[1] = client((cmd, payload) => {
        if (cmd === 'tracking_forget_device') {
          return { found: payload.id === 'd1', storageKeys: payload.check ? [] : ['of-device'] };
        }
        return cmd === 'tracking_forget_journey' ? { storageKeys: ['of-journey'] } : {};
      });
      others[2] = client((cmd, payload) => (cmd === 'forget_repair_journey' ? { found: payload.id === 'j1' } : {}));
      service = build();
      const asked = (from: number) =>
        others[from].send.mock.calls
          .filter(([{ cmd }]) => cmd !== 'retention_purge')
          .map(([{ cmd }, payload]) => [cmd, payload]);

      await expect(service.run(true)).resolves.toMatchObject({ erasuresRedone: 2, failed: [] });
      expect(files.delete).not.toHaveBeenCalled();
      expect([...asked(1), ...asked(2)].every(([, payload]) => (payload as { check?: boolean }).check)).toBe(true);

      others[1].send.mockClear();
      others[2].send.mockClear();
      await expect(service.run(false)).resolves.toMatchObject({ erasuresRedone: 2, failed: [] });
      expect(asked(1)).toEqual([
        ['tracking_forget_device', { id: 'd1', check: true }],
        ['tracking_forget_device', { id: 'd1' }],
        ['tracking_forget_device', { id: 'gone', check: true }],
        ['tracking_forget_journey', { journeyId: 'j1' }],
      ]);
      expect(asked(2)).toEqual([
        ['forget_repair_journey', { id: 'j1', check: true }],
        ['forget_repair_journey', { id: 'j1' }],
        ['forget_repair_journey', { id: 'gone', check: true }],
      ]);
      expect(files.delete.mock.calls).toEqual([[['of-device']], [['of-journey']]]);
    });

    it('says so when one fails, and goes on', async () => {
      deletion.delete.mockRejectedValueOnce(new Error('Deletion stopped at catalogue'));
      const report = await service.run(false);
      expect(report.failed).toEqual(['erasures']);
      expect(others[4].send).toHaveBeenCalledWith({ cmd: 'delete_repairer' }, { id: 'r1', exclude: true });
    });
  });

  it('takes the metadata out of stored photos, and only counts in a trial', async () => {
    const dir = path.join(uploads, 'devices', '7');
    fs.mkdirSync(dir, { recursive: true });
    const tagged = path.join(dir, 'a.jpg');
    fs.writeFileSync(tagged, await jpegWithPosition());
    fs.writeFileSync(path.join(dir, 'b.png'), await sharp(PIXEL).png().toBuffer());
    fs.writeFileSync(path.join(dir, 'c.pdf'), '%PDF-1.4');

    await expect(service.run(true)).resolves.toMatchObject({ photosWithMetadata: 1 });
    expect((await sharp(tagged).metadata()).exif).toBeDefined();

    await expect(service.run(false)).resolves.toMatchObject({ photosWithMetadata: 1 });
    expect((await sharp(tagged).metadata()).exif).toBeUndefined();
    await expect(service.run(false)).resolves.toMatchObject({ photosWithMetadata: 0 });
    expect(fs.readdirSync(dir).sort()).toEqual(['a.jpg', 'b.png', 'c.pdf']);
  });

  it('keeps a photo whole when its copy cannot be written', async () => {
    const dir = path.join(uploads, 'devices');
    fs.mkdirSync(dir, { recursive: true });
    const tagged = path.join(dir, 'a.jpg');
    const before = await jpegWithPosition();
    fs.writeFileSync(tagged, before);
    jest.spyOn(fs.promises, 'rename').mockRejectedValueOnce(new Error('ENOSPC'));
    await expect(service.run(false)).resolves.toMatchObject({ photosWithMetadata: 1 });
    expect(fs.readFileSync(tagged).equals(before)).toBe(true);
    expect(fs.readdirSync(dir)).toEqual(['a.jpg']);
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

  it('every night, counts only unless deletion is switched on, but finishes what was asked', async () => {
    const run = jest.spyOn(service, 'run').mockResolvedValue({} as never);
    await service.nightly();
    env.RETENTION_DELETE = 'true';
    await service.nightly();
    run.mockRejectedValueOnce(new Error('RETENTION_RUNNING'));
    await expect(service.nightly()).resolves.toBeUndefined();
    expect(run.mock.calls).toEqual([[true, true], [false, true], [false, true]]);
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
