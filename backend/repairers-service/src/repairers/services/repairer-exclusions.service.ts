import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Repairer } from '../repairer.entity';
import { RepairerExclusion } from '../repairer-exclusion.entity';
import {
  Identity,
  REPAIRER_EXCLUDED,
  exclusionKeys,
  lookupKeys,
  plain,
  sameBusiness,
} from '../exclusion';

/** Businesses removed on their request, which nothing may bring back. */
@Injectable()
export class RepairerExclusionsService {
  constructor(
    @InjectRepository(RepairerExclusion)
    private readonly exclusions: Repository<RepairerExclusion>,
    @InjectRepository(Repairer)
    private readonly repairers: Repository<Repairer>,
  ) {}

  async isExcluded(repairer: Identity): Promise<boolean> {
    const keys = lookupKeys(repairer);
    return keys.length > 0 && (await this.exclusions.count({ where: { hash: In(keys) } })) > 0;
  }

  /** Refuses an import or a proposal of a business that asked to be removed. */
  async assertAllowed(repairer: Identity): Promise<void> {
    if (await this.isExcluded(repairer)) throw new Error(REPAIRER_EXCLUDED);
  }

  /**
   * Keeps the business out of every import and proposal from now on, and
   * gives its pages to remove: its copies, as imports repeat, then this one.
   * Last, so that a removal stopped halfway can be asked again from it.
   */
  async exclude(id: string, reason: 'owner' | 'admin'): Promise<string[]> {
    const repairer = await this.repairers.findOne({ where: { repairer_id: id } });
    if (!repairer) throw new Error(`Repairer with id ${id} not found`);
    const keys = exclusionKeys(repairer);
    if (keys.length) {
      await this.exclusions
        .createQueryBuilder()
        .insert()
        .values(keys.map((hash) => ({ hash, reason })))
        .orIgnore()
        .execute();
    }
    const candidates: (Identity & { repairer_id: string })[] = await this.repairers.query(
      `SELECT repairer_id, name, postal_code, email, phone, source, repairer_import_id,
              latitude, longitude
         FROM repairers
        WHERE repairer_id <> $1
          AND (lower(trim(email)) = $2 OR repairer_import_id = $3
               OR regexp_replace(lower(postal_code), '[^a-z0-9]', '', 'g') = $4)`,
      [
        id,
        repairer.email?.trim().toLowerCase() || null,
        repairer.repairer_import_id?.trim() || null,
        plain(repairer.postal_code ?? '') || null,
      ],
    );
    return [
      ...candidates.filter((other) => sameBusiness(repairer, other)).map((other) => other.repairer_id),
      id,
    ];
  }
}
