import { Logger } from '@nestjs/common';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { LocalStorageService } from '../local-storage.service';

describe('LocalStorageService', () => {
  let dir: string;
  let storage: LocalStorageService;

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storage-'));
    storage = new LocalStorageService({
      get: (key: string, fallback: string) => (key === 'LOCAL_STORAGE_PATH' ? dir : fallback),
    } as never);
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('writes, reads and deletes a file', async () => {
    const { key, size } = await storage.uploadFile(Buffer.from('%PDF'), {
      folder: 'private/tracking',
      filename: 'a.pdf',
      mimeType: 'application/pdf',
    } as never);
    expect([key, size]).toEqual(['private/tracking/a.pdf', 4]);
    await expect(storage.getFile(key)).resolves.toEqual(Buffer.from('%PDF'));
    await storage.deleteFile(key);
    await expect(storage.getFile(key)).rejects.toThrow('not found');
  });

  it('takes a missing file as deleted, and says when one could not be', async () => {
    await expect(storage.deleteFile('gone.pdf')).resolves.toBeUndefined();
    jest.spyOn(fs.promises, 'unlink').mockRejectedValueOnce(Object.assign(new Error('busy'), { code: 'EBUSY' }));
    await expect(storage.deleteFile('a.pdf')).rejects.toThrow('busy');
  });
});
