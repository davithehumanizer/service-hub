import { Inject, Injectable, Logger } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { firstValueFrom } from 'rxjs';
import { StorageService } from 'src/storage/storage.service';

/**
 * Deletes the files of attachments that are gone. ownership-service keeps
 * their keys until told they are deleted, so one left behind is tried again
 * every night (docs/OPERATIONS.md, Retention).
 */
@Injectable()
export class DeletedFilesService {
  private readonly logger = new Logger(DeletedFilesService.name);

  constructor(
    @Inject('OWNERSHIP_SERVICE') private readonly ownership: ClientProxy,
    private readonly storage: StorageService,
  ) {}

  /** Never throws: the row, which is what the user sees, is already gone. */
  async delete(storageKeys: string[]): Promise<{ filesLeft: number }> {
    const deleted: string[] = [];
    for (const key of storageKeys) {
      try {
        await this.storage.deleteFile(key);
        deleted.push(key);
      } catch (error) {
        this.logger.error(`File not deleted: ${key}`, error?.stack);
      }
    }
    if (deleted.length) {
      try {
        await firstValueFrom(
          this.ownership.send({ cmd: 'deleted_files_done' }, { storageKeys: deleted }),
        );
      } catch (error) {
        // Deleted again the next night, which does nothing.
        this.logger.warn(`Deleted files not acknowledged: ${error?.message}`);
      }
    }
    return { filesLeft: storageKeys.length - deleted.length };
  }

  /** Those an earlier deletion left. */
  async finish(): Promise<{ filesLeft: number }> {
    const { storageKeys } = await firstValueFrom(
      this.ownership.send<{ storageKeys: string[] }>({ cmd: 'deleted_files' }, {}),
    );
    return this.delete(storageKeys);
  }
}
