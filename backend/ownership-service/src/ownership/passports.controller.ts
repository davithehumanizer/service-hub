import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { PassportsService } from './passports.service';
import { rpc } from './tracking-devices.controller';

/** Public passports, over TCP, for the gateway's /api/v1/passports. */
@Controller()
export class PassportsController {
  constructor(private readonly passports: PassportsService) {}

  @MessagePattern({ cmd: 'passport_get' })
  get(@Payload() { code }: { code: string }) {
    return rpc(() => this.passports.get(code));
  }

  @MessagePattern({ cmd: 'passport_photo' })
  photo(@Payload() { code, id }: { code: string; id: string }) {
    return rpc(() => this.passports.photo(code, id));
  }
}
