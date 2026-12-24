import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { Ownership } from './ownership.entity';
import { Actor, checked } from './actor';
import { normalizeCode } from './device-code';
import { sweep } from '../retention';

/** Also kept in `deleted_files` (AddDeletedFiles) until the gateway is done. */
type Files = { storageKeys: string[] };

const keysOf = async (m: EntityManager, ownershipIds: string[]): Promise<string[]> =>
  ownershipIds.length
    ? (
        await m.query(
          `SELECT "storageKey" FROM device_attachments WHERE "ownershipId" = ANY($1::uuid[])`,
          [ownershipIds],
        )
      ).map((r: { storageKey: string }) => r.storageKey)
    : [];

/** A user's devices, for their export, their deletion and their account's. */
@Injectable()
export class AccountDataService {
  constructor(
    @InjectRepository(Ownership) private readonly ownerships: Repository<Ownership>,
  ) {}

  /**
   * One of their own devices, archived or not, gone with its history and
   * files. The files are the gateway's to delete, the id for its journal.
   */
  async deleteDevice(code: string, actor: Actor): Promise<Files & { id: string }> {
    const { userId } = checked(actor);
    const stored = normalizeCode(code);
    const device = stored
      ? await this.ownerships.findOne({ where: { userId, code: stored } })
      : null;
    if (!device) throw new NotFoundException(`Device ${code} not found`);
    return { id: device.id, ...(await this.erase(device.id)) };
  }

  /** Deleted before, and back with a restored dump. With `check`, only looked for. */
  async forgetDevice(id: string, check: boolean): Promise<Files & { found: boolean }> {
    const found = Boolean(await this.ownerships.findOne({ where: { id } }));
    return { found, ...(found && !check ? await this.erase(id) : { storageKeys: [] }) };
  }

  private erase(id: string): Promise<Files> {
    return this.ownerships.manager.transaction(async (m) => {
      const storageKeys = await keysOf(m, [id]);
      await m.query(`DELETE FROM ownerships WHERE id = $1`, [id]);
      return { storageKeys };
    });
  }

  /**
   * What a repair journey wrote in its device's history, gone with it. Whose
   * journey it is, repair-monitor-service has checked.
   */
  async forgetJourney(journeyId: string): Promise<Files> {
    return this.ownerships.manager.transaction(async (m) => {
      const files: { storageKey: string }[] = await m.query(
        `SELECT a."storageKey" FROM device_attachments a
           JOIN device_events e ON e.id = a."eventId" WHERE e."journeyId" = $1`,
        [journeyId],
      );
      await m.query(`DELETE FROM device_events WHERE "journeyId" = $1`, [journeyId]);
      return { storageKeys: files.map((f) => f.storageKey) };
    });
  }

  /** The files whose attachment is gone, still to delete. */
  async deletedFiles(): Promise<Files> {
    const files: { storageKey: string }[] = await this.ownerships.manager.query(
      `SELECT "storageKey" FROM deleted_files ORDER BY "deletedAt"`,
    );
    return { storageKeys: files.map((f) => f.storageKey) };
  }

  /** The gateway has deleted them. */
  async deletedFilesDone(storageKeys: string[]): Promise<{ success: true }> {
    await this.ownerships.manager.query(
      `DELETE FROM deleted_files WHERE "storageKey" = ANY($1::text[])`,
      [storageKeys],
    );
    return { success: true };
  }

  /**
   * Its devices go, events, files and transfers with them. What it wrote on
   * devices held by others stays, without its name.
   */
  async forget(userId: number, email?: string | null): Promise<Files> {
    return this.ownerships.manager.transaction(async (m) => {
      const mine = (
        await m.query(`SELECT id FROM ownerships WHERE "userId" = $1`, [userId])
      ).map((r: { id: string }) => r.id);
      const storageKeys = await keysOf(m, mine);
      if (mine.length) {
        await m.query(`DELETE FROM ownerships WHERE id = ANY($1::uuid[])`, [mine]);
      }
      const unnamed: Array<[string, string]> = [
        ['ownerships', 'registeredByUserId'],
        ['device_events', 'authorUserId'],
        ['device_attachments', 'uploadedByUserId'],
        ['device_transfers', 'fromUserId'],
        ['device_transfers', 'createdByUserId'],
        ['device_transfers', 'acceptedByUserId'],
      ];
      for (const [table, column] of unnamed) {
        await m.query(`UPDATE ${table} SET "${column}" = NULL WHERE "${column}" = $1`, [userId]);
      }
      for (const side of ['from', 'to']) {
        await m.query(
          `UPDATE device_events SET data = jsonb_set(data, '{${side},userId}', 'null')
            WHERE type = 'transferred' AND data->'${side}'->>'userId' = $1`,
          [String(userId)],
        );
      }
      if (email) {
        await m.query(
          `UPDATE device_transfers
              SET "toEmail" = NULL,
                  status = CASE WHEN status = 'pending' THEN 'cancelled' ELSE status END
            WHERE "toEmail" = lower($1)`,
          [email],
        );
      }
      return { storageKeys };
    });
  }

  /**
   * The address a transfer was offered to, 30 days after the answer or after
   * the link ran out unanswered. The transfer stays in the device's history.
   */
  retention(dryRun: boolean) {
    return sweep(
      this.ownerships.manager,
      {
        finishedTransferAddresses: {
          table: 'device_transfers',
          set: '"toEmail" = NULL',
          where: `"toEmail" IS NOT NULL
                  AND (CASE WHEN status = 'pending' THEN "expiresAt" ELSE COALESCE("resolvedAt", "expiresAt") END)
                      < now() - interval '30 days'`,
        },
      },
      dryRun,
    );
  }

  /** The account's address changed: the transfers offered to the previous one follow it. */
  async moveEmail(from: string, to: string): Promise<{ success: true }> {
    if (from && to) {
      await this.ownerships.manager.query(
        `UPDATE device_transfers SET "toEmail" = lower($2) WHERE "toEmail" = lower($1)`,
        [from, to],
      );
    }
    return { success: true };
  }

  /**
   * Its devices with their whole history, what it wrote on others', and the
   * transfers it made or was offered. As on screen, another space's notes,
   * costs, durations and PDFs stay that space's own.
   */
  async export(userId: number, email?: string | null) {
    const m = this.ownerships.manager;
    const devices = await m.query(
      `SELECT id, code, "modelId", "deviceId", nickname, "serialNumber", "visualCondition",
              "usageIntensity", "acquiredAt", status, "statusChangedAt", "passportPublic",
              "createdAt", "archivedAt"
         FROM ownerships WHERE "userId" = $1`,
      [userId],
    );
    const events = await m.query(
      `SELECT e.id, o.code AS device, e.type, e."occurredAt", e.description,
              CASE WHEN e."authorUserId" = $1 THEN e.notes END AS notes,
              CASE WHEN e."authorUserId" = $1 THEN e.cost END AS cost,
              CASE WHEN e."authorUserId" = $1 THEN e."durationMinutes" END AS "durationMinutes",
              e.data, e.source, e."createdAt",
              COALESCE(e."authorUserId" = $1, false) AS "writtenByMe",
              COALESCE((SELECT json_agg(json_build_object('name', p.name, 'partNumber', p."partNumber",
                                                          'condition', p.condition))
                          FROM device_event_parts p WHERE p."eventId" = e.id), '[]') AS parts
         FROM device_events e JOIN ownerships o ON o.id = e."ownershipId"
        WHERE e."authorUserId" = $1 OR o."userId" = $1`,
      [userId],
    );
    const attachments = await m.query(
      `SELECT a.id, o.code AS device, a."eventId", a.kind, a."mimeType", a."originalName",
              a."sizeBytes", a."createdAt", a."storageKey",
              COALESCE(a."uploadedByUserId" = $1, false) AS "addedByMe"
         FROM device_attachments a JOIN ownerships o ON o.id = a."ownershipId"
        WHERE a."uploadedByUserId" = $1 OR (o."userId" = $1 AND a.kind <> 'document')`,
      [userId],
    );
    const transfers = await m.query(
      `SELECT o.code AS device, t."toEmail", t.status, t."createdAt", t."expiresAt", t."resolvedAt",
              (t."fromUserId" = $1 OR t."createdByUserId" = $1) AS "offeredByMe"
         FROM device_transfers t JOIN ownerships o ON o.id = t."ownershipId"
        WHERE t."fromUserId" = $1 OR t."createdByUserId" = $1 OR t."acceptedByUserId" = $1
           OR ($2::text IS NOT NULL AND t."toEmail" = lower($2))`,
      [userId, email ?? null],
    );
    return { devices, events, attachments, transfers };
  }
}
