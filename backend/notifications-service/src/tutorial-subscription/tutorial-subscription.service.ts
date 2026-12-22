import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TutorialSubscription } from './tutorial-subscription.entity';
import { sweep } from '../retention';

export interface CreateTutorialSubscriptionInput {
  email: string;
  /** The device model the user waits a tutorial for. */
  modelId?: number;
  deviceId?: string;
  issueTypes?: string[];
  locale: string;
  userId?: number;
}

@Injectable()
export class TutorialSubscriptionService {
  constructor(
    @InjectRepository(TutorialSubscription)
    private readonly tutorialSubscriptionRepo: Repository<TutorialSubscription>,
  ) {}

  async create(
    data: CreateTutorialSubscriptionInput,
  ): Promise<TutorialSubscription> {
    const subscription = this.tutorialSubscriptionRepo.create(data);
    return this.tutorialSubscriptionRepo.save(subscription);
  }

  /** An address's alerts, as typed in any case, for its owner's export. */
  async ofEmail(email: string): Promise<TutorialSubscription[]> {
    if (!email) return [];
    return this.tutorialSubscriptionRepo
      .createQueryBuilder('s')
      .where('lower(s.email) = lower(:email)', { email })
      .orderBy('s.createdAt', 'DESC')
      .getMany();
  }

  /** An alert is kept 12 months. */
  retention(dryRun: boolean) {
    return sweep(
      this.tutorialSubscriptionRepo.manager,
      {
        tutorialAlerts: {
          table: 'tutorial_subscriptions',
          where: `"createdAt" < now() - interval '12 months'`,
        },
      },
      dryRun,
    );
  }

  /** The account's address changed: its alerts follow it. */
  async moveEmail(from: string, to: string): Promise<{ moved: number }> {
    if (!from || !to) return { moved: 0 };
    const result = await this.tutorialSubscriptionRepo
      .createQueryBuilder()
      .update()
      .set({ email: to })
      .where('lower(email) = lower(:from)', { from })
      .execute();
    return { moved: result.affected ?? 0 };
  }

  /** An address's alerts, gone with its account. */
  async forget(email: string): Promise<{ deleted: number }> {
    if (!email) return { deleted: 0 };
    const result = await this.tutorialSubscriptionRepo
      .createQueryBuilder()
      .delete()
      .where('lower(email) = lower(:email)', { email })
      .execute();
    return { deleted: result.affected ?? 0 };
  }
}
