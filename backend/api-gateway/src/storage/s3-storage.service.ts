import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  NoSuchKey,
} from '@aws-sdk/client-s3';
import { StorageService } from './storage.service';
import { UploadOptions, UploadResult } from './storage.types';
import { withoutMetadata } from './without-metadata';

@Injectable()
export class S3StorageService extends StorageService {
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly publicBaseUrl: string;
  private readonly logger = new Logger(S3StorageService.name);

  constructor(private readonly configService: ConfigService) {
    super();

    const region = this.configService.get<string>('S3_REGION', 'us-east-1');
    const endpoint = this.configService.get<string>('S3_ENDPOINT');

    this.bucket = this.configService.get<string>(
      'S3_BUCKET_NAME',
      'service-hub',
    );
    this.publicBaseUrl = this.configService.get<string>(
      'S3_PUBLIC_BASE_URL',
      endpoint
        ? `${endpoint}/${this.bucket}`
        : `https://${this.bucket}.s3.${region}.amazonaws.com`,
    );

    this.client = new S3Client({
      region,
      ...(endpoint && {
        endpoint,
        forcePathStyle: true,
      }),
      credentials: {
        accessKeyId: this.configService.get<string>(
          'AWS_ACCESS_KEY_ID',
          'test',
        ),
        secretAccessKey: this.configService.get<string>(
          'AWS_SECRET_ACCESS_KEY',
          'test',
        ),
      },
    });
  }

  async uploadFile(
    buffer: Buffer,
    options: UploadOptions,
  ): Promise<UploadResult> {
    const key = `${options.folder}/${options.filename}`;
    const stored = await withoutMetadata(buffer, options.mimeType);

    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: stored,
        ContentType: options.mimeType,
      }),
    );

    this.logger.log(`Uploaded file to S3: ${key}`);

    return {
      key,
      url: this.getPublicUrl(key),
      size: stored.length,
    };
  }

  async deleteFile(key: string): Promise<void> {
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: key,
      }),
    );

    this.logger.log(`Deleted file from S3: ${key}`);
  }

  async getFile(key: string): Promise<Buffer> {
    try {
      const { Body } = await this.client.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      );
      return Buffer.from(await Body!.transformToByteArray());
    } catch (error) {
      if (error instanceof NoSuchKey) {
        throw new NotFoundException(`File ${key} not found`);
      }
      throw error;
    }
  }

  getPublicUrl(key: string): string {
    return `${this.publicBaseUrl}/${key}`;
  }
}
