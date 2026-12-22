import { Injectable, Logger } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { firstValueFrom } from 'rxjs';
import * as FormData from 'form-data';
import { IdentificationResponseDto } from './dto/identification-response.dto';
import { IdentificationResultDto } from './dto/identification-result.dto';
import { withoutMetadata } from '../storage/without-metadata';

@Injectable()
export class IdentificationService {
  private readonly logger = new Logger(IdentificationService.name);
  private readonly serviceUrl: string;

  constructor(
    private readonly httpService: HttpService,
    private readonly configService: ConfigService,
  ) {
    this.serviceUrl = this.configService.get<string>(
      'IDENTIFICATION_SERVICE_URL',
      'http://device-identification:8000',
    );
  }

  /** The photo is read by Gemini and kept nowhere on our side. */
  async identifyImage(file: any): Promise<IdentificationResponseDto> {
    const startTime = Date.now();

    this.logger.log(
      `Forwarding identification request for file: ${file.originalname}`,
    );
    this.logger.log('Device identification request received', {
      event: 'device_identification_request',
      category: 'device_identification',
      filename: file?.originalname,
      mimetype: file?.mimetype,
      size_bytes: file?.size,
    });

    const formData = new FormData();
    // Nothing of where the photo was taken goes to the model's provider.
    formData.append('file', await withoutMetadata(file.buffer, file.mimetype), {
      filename: file?.originalname,
      contentType: file?.mimetype,
    });

    try {
      const response = await firstValueFrom(
        this.httpService.post(`${this.serviceUrl}/analyze`, formData, {
          headers: {
            ...formData.getHeaders(),
          },
        }),
      );

      const result = response.data as IdentificationResultDto;
      const durationMs = Date.now() - startTime;

      this.logger.log('Device identification succeeded', {
        event: 'device_identification_success',
        category: 'device_identification',
        duration_ms: durationMs,
        identified_brand: result?.Brand ?? null,
        identified_model: result?.Model ?? null,
        identified_product: result?.Product ?? null,
        has_gtin: Boolean(result?.GTIN),
        has_release_date: Boolean(result?.ReleaseDate),
      });

      return {
        success: true,
        data: result,
        timestamp: new Date().toISOString(),
      };
    } catch (error) {
      const durationMs = Date.now() - startTime;
      const httpStatus: number | null = error.response?.status ?? null;
      const errorMessage: string =
        error.response?.data?.detail || error.message;

      if (httpStatus === 422) {
        this.logger.warn(`No device found in image: ${file.originalname}`);
        this.logger.warn('No device recognized in image', {
          event: 'device_identification_not_found',
          category: 'device_identification',
          duration_ms: durationMs,
          filename: file.originalname,
        });

        return {
          success: false,
          notFound: true,
          data: null,
          error: errorMessage,
          timestamp: new Date().toISOString(),
        };
      }

      this.logger.error(
        `Error calling identification service: ${error.message}`,
        error.stack,
      );
      this.logger.error('Device identification failed', {
        event: 'device_identification_failure',
        category: 'device_identification',
        duration_ms: durationMs,
        error_message: errorMessage,
        http_status: httpStatus,
      });

      return {
        success: false,
        notFound: false,
        data: null,
        error: errorMessage,
        timestamp: new Date().toISOString(),
      };
    }
  }
}
