import { Injectable, NotFoundException } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { DataSource, EntityManager, In, Repository } from "typeorm";
import { RepairJourney } from "./entities/repair-journey.entity";
import { sweep } from "../retention";

/** A declared record stays in the statistics, without its author or their words. */
const unnamed = (m: EntityManager, where: string, params: unknown[]) =>
  m.query(
    `UPDATE repair_records
        SET "submittedByUserId" = NULL, problem = NULL, "repairSolution" = NULL,
            "repairExplanation" = NULL
      WHERE ${where}`,
    params,
  );

/** Repair journeys deleted by their owner, exported, or forgotten with an account. */
@Injectable()
export class JourneyAccountService {
  constructor(
    @InjectRepository(RepairJourney)
    private readonly journeys: Repository<RepairJourney>,
    private readonly dataSource: DataSource,
  ) {}

  /**
   * A journey made without an account and never declared, once its link ran
   * out (90 days). With an account, it stays as long as the account.
   */
  retention(dryRun: boolean) {
    return sweep(
      this.journeys.manager,
      {
        undeclaredGuestJourneys: {
          table: "repair_journeys",
          where: `status = 'Pending' AND "userId" IS NULL AND "tokenExpiresAt" < now()`,
        },
      },
      dryRun,
    );
  }

  /**
   * By its account, or by the token kept in the browser that made it. With
   * `check`, only says that it may be.
   */
  async deleteJourney(
    id: string,
    userId?: string,
    tokens?: string[],
    check = false,
  ): Promise<{ success: true }> {
    const where: Record<string, unknown>[] = [];
    if (userId) where.push({ id, userId });
    if (tokens?.length) where.push({ id, declarationToken: In(tokens) });
    const journey = id && where.length ? await this.journeys.findOne({ where }) : null;
    if (!journey) throw new NotFoundException("Journey not found");
    if (!check) await this.erase(journey);
    return { success: true };
  }

  /** Deleted before, and back with a restored dump. With `check`, only looked for. */
  async forgetJourney(id: string, check: boolean): Promise<{ found: boolean }> {
    const journey = await this.journeys.findOne({ where: { id } });
    if (journey && !check) await this.erase(journey);
    return { found: Boolean(journey) };
  }

  private erase(journey: RepairJourney): Promise<void> {
    return this.dataSource.transaction(async (m) => {
      if (journey.repairRecordId) {
        await unnamed(m, "id = $1", [journey.repairRecordId]);
      }
      await m.query(`DELETE FROM repair_journeys WHERE id = $1`, [journey.id]);
    });
  }

  async forget(userId: string): Promise<{ success: true }> {
    await this.dataSource.transaction(async (m) => {
      await unnamed(m, `"submittedByUserId" = $1`, [userId]);
      await m.query(`DELETE FROM repair_journeys WHERE "userId" = $1`, [userId]);
    });
    return { success: true };
  }

  async export(userId: string) {
    const journeys = await this.journeys.find({
      where: { userId },
      order: { journeyDate: "DESC" },
    });
    const records = await this.dataSource.query(
      `SELECT * FROM repair_records WHERE "submittedByUserId" = $1`,
      [userId],
    );
    return { journeys, records };
  }
}
