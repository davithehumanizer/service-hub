import { Controller } from '@nestjs/common';
import { MessagePattern, Payload, RpcException } from '@nestjs/microservices';
import { RepairerClaimsService } from './services/repairer-claims.service';

const rpc = async <T>(work: () => Promise<T>): Promise<T> => {
  try {
    return await work();
  } catch (error) {
    throw new RpcException(error.message || 'Failed');
  }
};

/** "This is my business", for the gateway's public routes. */
@Controller()
export class RepairerClaimsController {
  constructor(private readonly claims: RepairerClaimsService) {}

  @MessagePattern({ cmd: 'repairer_claim_start' })
  start(@Payload() d: { repairerId: string }) {
    return rpc(() => this.claims.start(d.repairerId));
  }

  @MessagePattern({ cmd: 'repairer_claim_cancel' })
  cancel(@Payload() d: { token: string }) {
    return rpc(() => this.claims.cancel(d.token));
  }

  @MessagePattern({ cmd: 'repairer_claim_open' })
  open(@Payload() d: { token: string }) {
    return rpc(() => this.claims.open(d.token));
  }

  @MessagePattern({ cmd: 'repairer_claim_remove' })
  remove(@Payload() d: { token: string }) {
    return rpc(() => this.claims.remove(d.token));
  }

  @MessagePattern({ cmd: 'repairer_claim_correct' })
  correct(@Payload() d: { token: string; changes: Record<string, any> }) {
    return rpc(() => this.claims.correct(d.token, d.changes ?? {}));
  }
}
