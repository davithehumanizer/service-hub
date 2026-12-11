import { UploadOptions, UploadResult } from './storage.types';

export abstract class StorageService {
  abstract uploadFile(
    buffer: Buffer,
    options: UploadOptions,
  ): Promise<UploadResult>;
  abstract deleteFile(key: string): Promise<void>;
  /** A stored file's bytes; NotFoundException when it is not there. */
  abstract getFile(key: string): Promise<Buffer>;
  abstract getPublicUrl(key: string): string;
}
