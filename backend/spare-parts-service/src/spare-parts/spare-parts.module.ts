import { Module } from "@nestjs/common";
import { HttpModule } from "@nestjs/axios";
import { ConfigModule } from "@nestjs/config";
import { SparePartsAdapterService } from "./spare-parts.service";
import { SparePartsAdapterController } from "./spare-parts.controller";

@Module({
  imports: [HttpModule, ConfigModule],
  controllers: [SparePartsAdapterController],
  providers: [SparePartsAdapterService],
})
export class SparePartsAdapterModule {}
