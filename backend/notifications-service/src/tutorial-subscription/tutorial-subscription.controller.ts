import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import {
  TutorialSubscriptionService,
  CreateTutorialSubscriptionInput,
} from './tutorial-subscription.service';

@Controller()
export class TutorialSubscriptionController {
  constructor(
    private readonly tutorialSubscriptionService: TutorialSubscriptionService,
  ) {}

  @MessagePattern({ cmd: 'create_tutorial_subscription' })
  async create(@Payload() data: CreateTutorialSubscriptionInput) {
    return this.tutorialSubscriptionService.create(data);
  }

  @MessagePattern({ cmd: 'account_export' })
  async exportAccount(@Payload() data: { email: string }) {
    return { tutorialAlerts: await this.tutorialSubscriptionService.ofEmail(data.email) };
  }

  @MessagePattern({ cmd: 'account_email_changed' })
  async emailChanged(@Payload() data: { from: string; to: string }) {
    return this.tutorialSubscriptionService.moveEmail(data.from, data.to);
  }

  /** The gateway's daily erasure: counts only, unless `dryRun` is false. */
  @MessagePattern({ cmd: 'retention_purge' })
  async retention(@Payload() data: { dryRun?: boolean }) {
    return this.tutorialSubscriptionService.retention(data?.dryRun !== false);
  }

  @MessagePattern({ cmd: 'account_forget' })
  async forgetAccount(@Payload() data: { email: string }) {
    return this.tutorialSubscriptionService.forget(data.email);
  }
}
