import { Global, Module } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { OwnershipModule } from '../ownership.module';
import { OwnershipService } from '../ownership.service';
import { OwnershipController } from '../ownership.controller';
import { getRepositoryToken, TypeOrmModule } from '@nestjs/typeorm';
import { Ownership } from '../ownership.entity';
import { DeviceEvent } from '../device-event.entity';
import { DeviceEventPart } from '../device-event-part.entity';
import { DeviceEventsService } from '../device-events.service';
import { DeviceAttachment } from '../device-attachment.entity';
import { DeviceTransfer } from '../device-transfer.entity';
import { DeviceTransfersService } from '../device-transfers.service';

// What TypeOrmModule.forRoot provides the whole application.
const dataSource = { subscribers: [] as unknown[] };
@Global()
@Module({
  providers: [{ provide: DataSource, useValue: dataSource }],
  exports: [DataSource],
})
class DatabaseModule {}

describe('OwnershipModule', () => {
  let module: TestingModule;

  beforeEach(async () => {
    module = await Test.createTestingModule({
      imports: [
        DatabaseModule,
        TypeOrmModule.forFeature([Ownership, DeviceEvent, DeviceEventPart, DeviceAttachment, DeviceTransfer]),
        OwnershipModule,
      ],
    })
      .overrideProvider(getRepositoryToken(Ownership))
      .useValue({})
      .overrideProvider(getRepositoryToken(DeviceEvent))
      .useValue({})
      .overrideProvider(getRepositoryToken(DeviceEventPart))
      .useValue({})
      .overrideProvider(getRepositoryToken(DeviceAttachment))
      .useValue({})
      .overrideProvider(getRepositoryToken(DeviceTransfer))
      .useValue({})
      .compile();
  });

  it('should compile the module', () => {
    expect(module).toBeDefined();
    expect(module.get(OwnershipService)).toBeDefined();
    expect(module.get(OwnershipController)).toBeDefined();
    expect(module.get(DeviceEventsService)).toBeDefined();
    expect(module.get(DeviceTransfersService)).toBeDefined();
    // The registered event of every new device.
    expect(dataSource.subscribers).toHaveLength(1);
  });
});
