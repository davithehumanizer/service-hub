import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { Actor, Space } from './actor';
import { TrackingDashboardService } from './tracking-dashboard.service';
import { rpc } from './tracking-devices.controller';

/** A space's dashboard, over TCP, for the gateway's tracking/dashboard. */
@Controller()
export class TrackingDashboardController {
  constructor(private readonly dashboards: TrackingDashboardService) {}

  @MessagePattern({ cmd: 'tracking_dashboard' })
  dashboard(@Payload() d: { actor: Actor; space?: Space; since?: string }) {
    return rpc(() => this.dashboards.dashboard(d.actor, d.space, d.since));
  }
}
