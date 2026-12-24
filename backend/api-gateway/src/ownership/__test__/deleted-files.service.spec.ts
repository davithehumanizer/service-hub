import { Logger } from '@nestjs/common';
import { of, throwError } from 'rxjs';
import { DeletedFilesService } from '../deleted-files.service';

describe('DeletedFilesService', () => {
  const ownership = { send: jest.fn() };
  const storage = { deleteFile: jest.fn() };
  const service = new DeletedFilesService(ownership as never, storage as never);

  beforeEach(() => {
    jest.resetAllMocks();
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    ownership.send.mockReturnValue(of({ success: true }));
  });

  it('deletes them and says so, but for one left behind', async () => {
    storage.deleteFile.mockRejectedValueOnce(new Error('disk'));
    await expect(service.delete(['a', 'b'])).resolves.toEqual({ filesLeft: 1 });
    expect(ownership.send.mock.calls).toEqual([[{ cmd: 'deleted_files_done' }, { storageKeys: ['b'] }]]);
  });

  it('never fails what deleted the row, and asks nothing for no file', async () => {
    ownership.send.mockReturnValueOnce(throwError(() => new Error('down')));
    await expect(service.delete(['a'])).resolves.toEqual({ filesLeft: 0 });
    ownership.send.mockClear();
    await expect(service.delete([])).resolves.toEqual({ filesLeft: 0 });
    expect(ownership.send).not.toHaveBeenCalled();
  });

  it('finishes what earlier deletions left', async () => {
    ownership.send.mockReturnValueOnce(of({ storageKeys: ['c'] }));
    await expect(service.finish()).resolves.toEqual({ filesLeft: 0 });
    expect(storage.deleteFile).toHaveBeenCalledWith('c');
    expect(ownership.send).toHaveBeenLastCalledWith({ cmd: 'deleted_files_done' }, { storageKeys: ['c'] });
  });
});
