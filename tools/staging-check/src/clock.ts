// LOCAL ONLY. The passage of time, for the one gate on this platform that cannot be waited out.
//
// WHY THIS EXISTS. A dispute reaches a TrustOps reviewer only when two clocks run out: C13's
// mediation window (`disputes.mediation_window_hours`, 48 by default) and M3 D2's evidence window
// (`disputes.evidence_window_days`, 5 by default). Neither can be configured short enough to walk:
// `mediationDeadline` takes whole HOURS with `min: 1` and `evidenceDeadline` takes whole DAYS with
// `min: 1`, so the fastest the platform can possibly be made to hand a case to a reviewer is about
// twenty-five hours. That is why F-035 sat at `Built, awaiting check` with an empty queue.
//
// WHAT THIS DOES AND DOES NOT FAKE. This moves ONE named dispute's deadline into the past and then
// asks the REAL worker to run the REAL sweep. That is the whole of the fiction, and it is exactly
// one sentence: *a day passed*. Everything the check is actually about still happens for real —
// the buyer opens the dispute through the UI, the platform computes the deadlines, the platform's
// own `sweepMediationDeadlines` / `sweepEvidenceDeadlines` decide the case may move, the platform's
// own guarded transition moves it, the platform's own events fire, and a reviewer decides it in the
// console. Nothing writes a dispute, a status or a decision.
//
// This is the line the F-035 entry in walks.ts drew and refused to cross — "writing the dispute
// straight into the database would make the check a lie about the thing it checks" — and it still
// holds. Writing the dispute would fake the subject of the check. Ageing a deadline fakes the
// calendar, which is not what F-035 is about and is not something a reviewer could observe.
//
// HOW THE SWEEP IS RUN. Not by reimplementing it, and not by waiting five minutes for the cron.
// `startScheduler` listens on the `scheduler.cron` BullMQ queue and dispatches by job name, so
// putting one occurrence on that queue makes the running worker process execute the registered
// handler immediately. If that enqueue fails or no worker is listening, the ordinary `*/5` cron
// still fires within five minutes and the poll below still sees the move — the enqueue is an
// accelerator, and the platform's own schedule is the guarantee.
//
// REFUSALS. The database and Redis must both be on loopback, and `run.ts` only ever builds this on
// the `local` environment, so an `elapse` step in a staging run finds no clock and fails loudly
// rather than quietly reaching for a deployment.
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../../..');
const BACKEND = path.join(REPO, 'apps/backend-api');

/** Loaded from the backend's own dependencies, the way `seed-local.mjs` does. */
const require = createRequire(path.join(BACKEND, 'package.json'));

const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1']);

/** The two dispute clocks a walk can run out, and the column each one lives in. */
export const DISPUTE_CLOCKS = Object.freeze({
  mediation: {
    column: 'mediation_deadline_at',
    job: 'disputes.mediation-deadlines',
    from: 'MEDIATION',
  },
  evidence: {
    column: 'evidence_deadline_at',
    job: 'disputes.evidence-deadlines',
    from: 'OPEN_EVIDENCE_COLLECTION',
  },
});

export type DisputeClock = keyof typeof DISPUTE_CLOCKS;

export const isDisputeClock = (value: string): value is DisputeClock => value in DISPUTE_CLOCKS;

export interface Elapsed {
  /** The case the platform moved, named the way the console names it. */
  disputeNumber: number;
  /** What it was in before the sweep, read from the row rather than assumed. */
  was: string;
  /** What the platform's own sweep moved it to. */
  now: string;
  /** How long the poll waited, so a slow run is visible in the record. */
  waitedMs: number;
}

export class ClockRefused extends Error {}

interface BackendEnv {
  postgresUrl: string;
  redisUrl: string;
}

function readBackendEnv(): BackendEnv {
  const file = process.env.KOMTRU_BACKEND_ENV ?? path.join(BACKEND, '.env');
  if (!existsSync(file)) {
    throw new ClockRefused(`No ${file}. Run \`pnpm env:backend --force\` in this worktree first.`);
  }
  const env: Record<string, string> = {};
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line);
    if (match?.[1] !== undefined && match[2] !== undefined) {
      env[match[1]] = match[2].replace(/^["']|["']$/g, '');
    }
  }

  const postgresUrl = env['POSTGRES_DIRECT_URL'] ?? env['POSTGRES_URL'];
  if (postgresUrl === undefined || postgresUrl === '') {
    throw new ClockRefused('Neither POSTGRES_DIRECT_URL nor POSTGRES_URL is set in the backend env.');
  }
  const redisUrl = env['REDIS_URL'];
  if (redisUrl === undefined || redisUrl === '') {
    throw new ClockRefused('REDIS_URL is not set in the backend env.');
  }

  // Both, not just Postgres: ageing a row on this laptop and then telling a deployment's worker to
  // sweep would be the same mistake wearing the other hat.
  for (const [what, url] of [
    ['database', postgresUrl],
    ['Redis', redisUrl],
  ] as const) {
    const host = new URL(url).hostname;
    if (!LOOPBACK.has(host)) {
      throw new ClockRefused(
        `Refusing to move a clock: the ${what} in the backend env is on ${host}, not this machine. ` +
          'This only ever runs against a local stack.',
      );
    }
  }

  return { postgresUrl, redisUrl };
}

/** Minimal shapes for the two untyped requires, so nothing below is an unchecked `any`. */
interface PgClient {
  connect(): Promise<void>;
  end(): Promise<void>;
  query(text: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}
interface BullQueue {
  add(name: string, data: unknown): Promise<unknown>;
  close(): Promise<void>;
}

export interface Clock {
  /**
   * Run one of a dispute's clocks out, then let the platform move the case.
   *
   * Resolves only when the case has genuinely reached `reaches` in the database. A timeout is a
   * FAILURE, never a pass: a sweep that did not move the case is the defect this would be hiding.
   */
  elapseDispute(input: {
    tradeId: string;
    clock: DisputeClock;
    reaches: string;
    withinMs?: number;
  }): Promise<Elapsed>;
  close(): Promise<void>;
}

/** The poll's default ceiling: comfortably past the platform's own five-minute cron, the fallback. */
const DEFAULT_WITHIN_MS = 6 * 60_000;
const POLL_EVERY_MS = 1_000;

export function createLocalClock(): Clock {
  const { postgresUrl, redisUrl } = readBackendEnv();

  const { Client } = require('pg') as { Client: new (config: { connectionString: string }) => PgClient };
  const { Queue } = require('bullmq') as {
    Queue: new (name: string, opts: { connection: { url: string }; prefix: string }) => BullQueue;
  };

  let client: PgClient | undefined;
  const db = async (): Promise<PgClient> => {
    if (client === undefined) {
      const made = new Client({ connectionString: postgresUrl });
      await made.connect();
      client = made;
    }
    return client;
  };

  let queue: BullQueue | undefined;
  // `komtru:bull` and `scheduler.cron` are `BULL_PREFIX` and `SCHEDULER_QUEUE_NAME`; they are
  // repeated rather than imported because this tool does not depend on the backend's source.
  const cron = (): BullQueue => {
    queue ??= new Queue('scheduler.cron', { connection: { url: redisUrl }, prefix: 'komtru:bull' });
    return queue;
  };

  return {
    async elapseDispute({ tradeId, clock, reaches, withinMs = DEFAULT_WITHIN_MS }) {
      const { column, job, from } = DISPUTE_CLOCKS[clock];
      const pg = await db();

      // The newest case on this trade. `dispute_cases_one_active_per_trade` means there is at most
      // one live case, but a trade disputed on an earlier run would still have an old closed row.
      const found = await pg.query(
        `select id, dispute_number, status
           from disputes.dispute_cases
          where trade_id = $1
          order by created_at desc
          limit 1`,
        [tradeId],
      );
      const row = found.rows[0];
      if (row === undefined) {
        throw new ClockRefused(
          `No dispute on trade ${tradeId}. The step that opens one must run before its clock can be moved.`,
        );
      }
      const id = String(row['id']);
      const disputeNumber = Number(row['dispute_number']);
      const was = String(row['status']);
      if (was !== from) {
        throw new ClockRefused(
          `The ${clock} clock only applies to a case in ${from}, and dispute #${String(disputeNumber)} is in ` +
            `${was}. Either an earlier step did not do what it was meant to, or the walk moves the clocks ` +
            'in the wrong order.',
        );
      }

      // One minute into the past, not a year: the deadline is exclusive (`isPast` in
      // domain/windows.ts), so a minute is already enough for the sweep to pick the case up, and a
      // small shift keeps the row readable to anyone looking at what the check did.
      await pg.query(
        `update disputes.dispute_cases set ${column} = now() - interval '1 minute' where id = $1`,
        [id],
      );

      // Ask the running worker to sweep now. A failure here is survivable — the cron is the
      // guarantee — so it must not abort the step before the poll has had its say.
      let nudged = true;
      try {
        await cron().add('run', { job });
      } catch {
        nudged = false;
      }

      const started = Date.now();
      for (;;) {
        const seen = await pg.query('select status from disputes.dispute_cases where id = $1', [id]);
        // Narrowed rather than coerced: `pg` types a row's cell as `any`, so `String(...)` over it
        // would stringify an object to "[object Object]" and then compare that to a status name —
        // a mismatch reported as "the sweep did not run".
        const cell: unknown = seen.rows[0]?.['status'];
        const status = typeof cell === 'string' ? cell : '';
        if (status === reaches) {
          return { disputeNumber, was, now: status, waitedMs: Date.now() - started };
        }
        if (Date.now() - started > withinMs) {
          throw new ClockRefused(
            `Dispute #${String(disputeNumber)} was ${was} with its ${clock} deadline a minute past, and after ` +
              `${String(Math.round((Date.now() - started) / 1000))}s of ${job} it is ${status}, not ${reaches}. ` +
              (nudged
                ? 'The worker was asked to sweep and the platform’s own cron has had its turn too.'
                : 'The worker could not be asked to sweep directly, so only the cron ran — check the worker is up.'),
          );
        }
        await new Promise((resolve) => setTimeout(resolve, POLL_EVERY_MS));
      }
    },

    async close() {
      await queue?.close();
      await client?.end();
      queue = undefined;
      client = undefined;
    },
  };
}
