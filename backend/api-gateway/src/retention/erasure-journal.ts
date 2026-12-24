import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import * as fs from 'fs';
import * as path from 'path';

/** As long as the oldest dump that can be restored, 30 days (docs/OPERATIONS.md, Backups). */
const KEPT_MS = 31 * 24 * 60 * 60 * 1000;

/** An account is told apart from a later one given its number by its creation. */
type Erased =
  | { account: number; created: string }
  | { repairer: string }
  | { device: string }
  | { journey: string };

export type Erasure = { at: string } & Erased;

const parse = (line: string): Erasure | null => {
  try {
    return JSON.parse(line) as Erasure;
  } catch {
    return null;
  }
};

/**
 * The erasures asked for, written outside the database: a dump restored
 * brings back what was erased since, and the nightly retention erases it again.
 */
@Injectable()
export class ErasureJournal {
  private readonly logger = new Logger(ErasureJournal.name);
  private readonly file: string;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(config: ConfigService) {
    this.file = config.get<string>('ERASURE_JOURNAL_PATH', '/app/erasures/erasures.jsonl');
  }

  /** Never fails: the erasure is done, its line is only a safety. */
  record(erasure: Erased): Promise<void> {
    return this.serial(async () => {
      try {
        await fs.promises.mkdir(path.dirname(this.file), { recursive: true });
        const line = JSON.stringify({ at: new Date().toISOString(), ...erasure });
        await fs.promises.appendFile(this.file, `${line}\n`);
      } catch (error) {
        this.logger.error('Erasure not recorded: a restored dump would bring it back', error?.stack);
      }
    });
  }

  /** The erasures still kept; with `prune`, the older ones leave the file. */
  recent(prune: boolean): Promise<Erasure[]> {
    return this.serial(async () => {
      const lines = (await fs.promises.readFile(this.file, 'utf8').catch(() => ''))
        .split('\n')
        .filter(Boolean);
      const since = Date.now() - KEPT_MS;
      const kept = lines.filter((line) => Date.parse(parse(line)?.at ?? '') >= since);
      if (prune && kept.length < lines.length) {
        await fs.promises.writeFile(`${this.file}.part`, kept.map((line) => `${line}\n`).join(''));
        await fs.promises.rename(`${this.file}.part`, this.file);
      }
      return kept.map((line) => parse(line) as Erasure);
    });
  }

  /** One at a time: an append between a read and its rewrite would be lost. */
  private serial<T>(task: () => Promise<T>): Promise<T> {
    const next = this.queue.then(task, task);
    this.queue = next.catch(() => undefined);
    return next;
  }
}

@Global()
@Module({ imports: [ConfigModule], providers: [ErasureJournal], exports: [ErasureJournal] })
export class ErasureJournalModule {}
