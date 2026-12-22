import { Module } from '@nestjs/common';
import { ElasticsearchModule } from '@nestjs/elasticsearch';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { DeviceSearchService } from './device-search.service';
import { ModelSearchService } from './model-search.service';

@Module({
  imports: [
    ConfigModule,
    ElasticsearchModule.registerAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => {
        const password = configService.get<string>('ELASTICSEARCH_PASSWORD');
        return {
          node: configService.get<string>('ELASTICSEARCH_URL') || 'http://localhost:9200',
          // Only when its security is on, as in production (docs/OPERATIONS.md, Logs).
          ...(password
            ? { auth: { username: configService.get<string>('ELASTICSEARCH_USERNAME') ?? 'service_hub', password } }
            : {}),
        };
      },
      inject: [ConfigService],
    }),
  ],
  providers: [DeviceSearchService, ModelSearchService],
  exports: [DeviceSearchService, ModelSearchService],
})
export class SearchModule {}
