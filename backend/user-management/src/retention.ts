import { EntityManager } from 'typeorm';

/** Rows of a table to erase, or, with `set`, columns of them to empty. */
export type Rule = { table: string; where: string; set?: string };

/**
 * Counts what each rule matches, or applies it; either way, how many rows.
 * The gateway runs it every day (docs/OPERATIONS.md, Retention).
 */
export async function sweep(
  m: EntityManager,
  rules: Record<string, Rule>,
  dryRun: boolean,
): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const [name, rule] of Object.entries(rules)) {
    const change = rule.set
      ? `UPDATE ${rule.table} SET ${rule.set}`
      : `DELETE FROM ${rule.table}`;
    const [{ n }] = await m.query(
      dryRun
        ? `SELECT count(*)::int AS n FROM ${rule.table} WHERE ${rule.where}`
        : `WITH done AS (${change} WHERE ${rule.where} RETURNING 1) SELECT count(*)::int AS n FROM done`,
    );
    counts[name] = n;
  }
  return counts;
}
