import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MoreThan, Repository } from 'typeorm';
import { createHash, randomBytes } from 'crypto';
import { RepairerClaim } from '../repairer-claim.entity';
import { Repairer } from '../repairer.entity';
import { IRepairersService } from '../interfaces/repairers-service.interface';
import { RepairerExclusionsService } from './repairer-exclusions.service';
import { RepairerProposalsService } from './repairer-proposals.service';
import { sweep } from '../../retention';

/** A link lasts an hour; a repairer gets one at most every ten minutes. */
const LINK_TTL_MS = 60 * 60 * 1000;

const hashOf = (token: string) => createHash('sha256').update(token).digest('hex');

/**
 * "This is my business": whoever holds the address on a repairer's page
 * receives a link there, then corrects the page (reviewed like any change)
 * or removes it for good.
 */
@Injectable()
export class RepairerClaimsService {
  constructor(
    @InjectRepository(RepairerClaim)
    private readonly claims: Repository<RepairerClaim>,
    @Inject('IRepairersService')
    private readonly repairersService: IRepairersService,
    private readonly exclusions: RepairerExclusionsService,
    private readonly proposals: RepairerProposalsService,
  ) {}

  /** The link, for the gateway to send to the page's own address. */
  async start(repairerId: string): Promise<{ token: string; email: string; name: string }> {
    const repairer = await this.repairersService.findOne(repairerId);
    const email = repairer.email?.trim();
    if (!email) throw new Error('REPAIRER_HAS_NO_EMAIL');
    const [{ recent }] = await this.claims.query(
      `SELECT EXISTS (SELECT 1 FROM repairer_claims
         WHERE repairer_id = $1 AND created_at > now() - interval '10 minutes') AS recent`,
      [repairerId],
    );
    if (recent) throw new Error('CLAIM_TOO_SOON');
    const token = randomBytes(32).toString('base64url');
    await this.claims.save(
      this.claims.create({
        repairer_id: repairerId,
        token_hash: hashOf(token),
        expires_at: new Date(Date.now() + LINK_TTL_MS),
      }),
    );
    return { token, email, name: repairer.name };
  }

  /** The email did not leave: the visitor may ask again at once. */
  async cancel(token: string): Promise<void> {
    if (token) await this.claims.delete({ token_hash: hashOf(token) });
  }

  /** The page as it stands, to correct; the link stays usable. */
  async open(token: string): Promise<Repairer> {
    const claim = await this.valid(token);
    return this.repairersService.findOne(claim.repairer_id);
  }

  /** Gone from the directory, and kept out of every import. */
  async remove(token: string): Promise<{ removed: true; repairerId: string }> {
    const claim = await this.valid(token);
    const pages = await this.exclusions.exclude(claim.repairer_id, 'owner');
    for (const page of pages) await this.repairersService.delete(page);
    return { removed: true, repairerId: claim.repairer_id };
  }

  /** Waits for an administrator, as any change to a published repairer. */
  async correct(token: string, changes: Record<string, any>): Promise<{ changed: boolean }> {
    const claim = await this.valid(token);
    const result = await this.proposals.ownerChange(claim.repairer_id, changes);
    await this.claims.delete(claim.id);
    return result;
  }

  /** Links a day after they ran out. */
  retention(dryRun: boolean) {
    return sweep(
      this.claims.manager,
      {
        expiredRepairerClaims: {
          table: 'repairer_claims',
          where: `expires_at < now() - interval '1 day'`,
        },
      },
      dryRun,
    );
  }

  private async valid(token: string): Promise<RepairerClaim> {
    const claim = token
      ? await this.claims.findOne({
          where: { token_hash: hashOf(token), expires_at: MoreThan(new Date()) },
        })
      : null;
    if (!claim) throw new Error('INVALID_OR_EXPIRED_TOKEN');
    return claim;
  }
}
