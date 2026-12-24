import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { AccountDataService } from '../account-data.service';
import { AccountDataController } from '../account-data.controller';

describe('AccountDataService', () => {
  let query: jest.Mock;
  let repo: { findOne: jest.Mock; manager: Record<string, unknown> };
  let service: AccountDataService;
  const sql = () =>
    query.mock.calls.map(([text, params]: [string, unknown[]]) => [text.replace(/\s+/g, ' ').trim(), params]);

  beforeEach(() => {
    query = jest.fn(async (text: string) =>
      text.includes('SELECT "storageKey"') ? [{ storageKey: 'private/tracking/a.pdf' }] : [],
    );
    const manager = { query, transaction: jest.fn(async (work: (m: object) => unknown) => work({ query })) };
    repo = { findOne: jest.fn(), manager };
    service = new AccountDataService(repo as never);
  });

  describe('deleteDevice', () => {
    it('deletes one of its own devices, archived or not, and names its files', async () => {
      repo.findOne.mockResolvedValue({ id: 'own-1', userId: 7 });
      await expect(service.deleteDevice('sh-abc123', { userId: 7 })).resolves.toEqual({
        id: 'own-1',
        storageKeys: ['private/tracking/a.pdf'],
      });
      expect(repo.findOne).toHaveBeenCalledWith({ where: { userId: 7, code: 'SH-ABC123' } });
      expect(sql().at(-1)).toEqual(['DELETE FROM ownerships WHERE id = $1', ['own-1']]);
    });

    it("refuses another's device, a bad code and a missing actor", async () => {
      repo.findOne.mockResolvedValue(null);
      await expect(service.deleteDevice('SH-ABC123', { userId: 7 })).rejects.toThrow(NotFoundException);
      await expect(service.deleteDevice('', { userId: 7 })).rejects.toThrow(NotFoundException);
      await expect(service.deleteDevice('SH-ABC123', undefined as never)).rejects.toThrow(ForbiddenException);
      expect(query).not.toHaveBeenCalled();
    });
  });

  it('deletes again a device a restored dump brought back, or only looks for it', async () => {
    repo.findOne.mockResolvedValue(null);
    await expect(service.forgetDevice('own-1', false)).resolves.toEqual({ found: false, storageKeys: [] });
    repo.findOne.mockResolvedValue({ id: 'own-1' });
    await expect(service.forgetDevice('own-1', true)).resolves.toEqual({ found: true, storageKeys: [] });
    expect(query).not.toHaveBeenCalled();
    await expect(service.forgetDevice('own-1', false)).resolves.toEqual({
      found: true,
      storageKeys: ['private/tracking/a.pdf'],
    });
    expect(repo.findOne).toHaveBeenLastCalledWith({ where: { id: 'own-1' } });
    expect(sql().at(-1)).toEqual(['DELETE FROM ownerships WHERE id = $1', ['own-1']]);
  });

  it('takes a repair journey out of the history, and names the files that go with it', async () => {
    query.mockImplementation(async (text: string) => (text.startsWith('SELECT') ? [{ storageKey: 'k1' }] : []));
    await expect(service.forgetJourney('j-1')).resolves.toEqual({ storageKeys: ['k1'] });
    expect(sql()).toEqual([
      [expect.stringContaining('WHERE e."journeyId" = $1'), ['j-1']],
      ['DELETE FROM device_events WHERE "journeyId" = $1', ['j-1']],
    ]);
  });

  it('keeps the files of deleted attachments until told they are gone', async () => {
    await expect(service.deletedFiles()).resolves.toEqual({ storageKeys: ['private/tracking/a.pdf'] });
    await expect(service.deletedFilesDone(['k1'])).resolves.toEqual({ success: true });
    expect(sql().at(-1)).toEqual(['DELETE FROM deleted_files WHERE "storageKey" = ANY($1::text[])', [['k1']]]);
  });

  describe('forget', () => {
    it('deletes its devices and unnames what it wrote elsewhere', async () => {
      query.mockImplementation(async (text: string) =>
        text.startsWith('SELECT id FROM ownerships')
          ? [{ id: 'own-1' }, { id: 'own-2' }]
          : text.includes('SELECT "storageKey"')
            ? [{ storageKey: 'k1' }, { storageKey: 'k2' }]
            : [],
      );
      await expect(service.forget(7, 'Me@Example.org')).resolves.toEqual({ storageKeys: ['k1', 'k2'] });
      const done = sql();
      expect(done).toContainEqual(['DELETE FROM ownerships WHERE id = ANY($1::uuid[])', [['own-1', 'own-2']]]);
      for (const column of ['registeredByUserId', 'authorUserId', 'uploadedByUserId', 'fromUserId', 'createdByUserId', 'acceptedByUserId']) {
        expect(done).toContainEqual([expect.stringContaining(`SET "${column}" = NULL WHERE "${column}" = $1`), [7]]);
      }
      expect(done).toContainEqual([expect.stringContaining(`'{from,userId}'`), ['7']]);
      expect(done).toContainEqual([expect.stringContaining(`'{to,userId}'`), ['7']]);
      expect(done.at(-1)).toEqual([expect.stringContaining('SET "toEmail" = NULL'), ['Me@Example.org']]);
    });

    it('with no device and no address, only unnames', async () => {
      await expect(service.forget(7)).resolves.toEqual({ storageKeys: [] });
      expect(sql().some(([text]) => (text as string).startsWith('DELETE'))).toBe(false);
      expect(sql().some(([text]) => (text as string).includes('toEmail'))).toBe(false);
    });
  });

  it('exports its devices, its entries, its files and its transfers', async () => {
    query.mockImplementation(async (text: string) => [{ from: text.split('FROM')[1]?.trim().split(' ')[0] }]);
    const data = await service.export(7, 'me@example.org');
    expect(Object.keys(data)).toEqual(['devices', 'events', 'attachments', 'transfers']);
    const [, events, attachments] = sql();
    // The whole history of the devices it holds, another space's figures and notes withheld.
    expect(events[0]).toContain('WHERE e."authorUserId" = $1 OR o."userId" = $1');
    expect(events[0]).toContain('CASE WHEN e."authorUserId" = $1 THEN e.notes END AS notes');
    // Photos pass on with a device, another space's PDFs do not.
    expect(attachments[0]).toContain(`OR (o."userId" = $1 AND a.kind <> 'document')`);
    expect(query.mock.calls.at(-1)[1]).toEqual([7, 'me@example.org']);
    await service.export(7);
    expect(query.mock.calls.at(-1)[1]).toEqual([7, null]);
  });

  it('moves the transfers offered to a previous address to the new one', async () => {
    await expect(service.moveEmail('Old@example.org', 'New@example.org')).resolves.toEqual({ success: true });
    expect(sql()).toEqual([
      ['UPDATE device_transfers SET "toEmail" = lower($2) WHERE "toEmail" = lower($1)', ['Old@example.org', 'New@example.org']],
    ]);
    await service.moveEmail('', 'New@example.org');
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('is reached over TCP', async () => {
    const controller = new AccountDataController(service);
    repo.findOne.mockResolvedValue({ id: 'own-1' });
    await expect(controller.deleteDevice({ code: 'SH-ABC123', actor: { userId: 7 } })).resolves.toEqual({
      id: 'own-1',
      storageKeys: ['private/tracking/a.pdf'],
    });
    await expect(controller.forgetDevice({ id: 'own-1', check: true })).resolves.toEqual({
      found: true,
      storageKeys: [],
    });
    await expect(controller.forget({ userId: 7 })).resolves.toEqual({ storageKeys: [] });
    await expect(controller.forgetJourney({ journeyId: 'j-1' })).resolves.toEqual({ storageKeys: [] });
    await expect(controller.deletedFiles()).resolves.toEqual({ storageKeys: ['private/tracking/a.pdf'] });
    await expect(controller.deletedFilesDone({ storageKeys: ['k1'] })).resolves.toEqual({ success: true });
    await expect(controller.emailChanged({ from: 'a@b.c', to: 'd@e.f' })).resolves.toEqual({ success: true });
    await expect(controller.export({ userId: 7 })).resolves.toEqual(
      expect.objectContaining({ devices: [] }),
    );
  });
});
