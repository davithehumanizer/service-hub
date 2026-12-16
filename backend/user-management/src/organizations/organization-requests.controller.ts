import { Controller } from '@nestjs/common';
import { MessagePattern, Payload, RpcException } from '@nestjs/microservices';
import {
  OrganizationRequestsService,
  RequestInput,
} from './organization-requests.service';

// An HttpException thrown here would reach the gateway as "Internal server
// error": its message and its status are passed on instead.
const rpc = async <T>(work: () => Promise<T>): Promise<T> => {
  try {
    return await work();
  } catch (error) {
    throw new RpcException({
      message: (error as Error).message,
      status: (error as { status?: number }).status,
    });
  }
};

/** Requests for an organization over TCP, for the gateway's routes (docs/device-tracking.md §6.16). */
@Controller()
export class OrganizationRequestsController {
  constructor(private readonly requests: OrganizationRequestsService) {}

  @MessagePattern({ cmd: 'organization_request_code' })
  code(@Payload() { code }: { code: string }) {
    return rpc(async () => ({ code, status: await this.requests.codeStatus(code) }));
  }

  @MessagePattern({ cmd: 'organization_request_mine' })
  mine(@Payload() { userId }: { userId: number }) {
    return rpc(() => this.requests.mine(userId));
  }

  @MessagePattern({ cmd: 'organization_request_submit' })
  submit(@Payload() { userId, ...input }: RequestInput & { userId: number }) {
    return rpc(() => this.requests.submit(userId, input));
  }

  @MessagePattern({ cmd: 'organization_requests_pending' })
  pending() {
    return rpc(() => this.requests.pending());
  }

  @MessagePattern({ cmd: 'organization_request_approve' })
  approve(
    @Payload()
    d: { requestId: string; userId: number; name?: string; code?: string },
  ) {
    return rpc(() =>
      this.requests.approve(d.requestId, d.userId, { name: d.name, code: d.code }),
    );
  }

  @MessagePattern({ cmd: 'organization_request_reject' })
  reject(
    @Payload() d: { requestId: string; userId: number; reason?: string | null },
  ) {
    return rpc(() => this.requests.reject(d.requestId, d.userId, d.reason));
  }
}
