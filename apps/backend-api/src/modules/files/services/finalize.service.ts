// Finalize, as behaviour rather than as a route (T-040's HTTP half).
//
// `requestFinalize` moves the row to RECONCILING; the job that follows is what actually asks
// Cloudinary whether the bytes landed. Both halves have to happen, and the ordering around BullMQ's
// deduplication below is subtle enough that a second copy of it elsewhere would eventually drift —
// so it lives here once, and both the consumer route (`POST /files/:id/finalize`) and the Park agent
// route (T-092, a LOGISTICS session that the consumer route's scope locks out) call this.
import type { Db } from '../../../db/index.js';
import type { Logger } from '../../../platform/logger.js';
import type { QueueFactory } from '../../../platform/queue/factory.js';
import { FILES_QUEUES, type FinalizeUploadJob } from '../domain/queues.js';
import type { FileRecord } from '../infrastructure/postgres/schema/index.js';
import { requestFinalize } from './file.service.js';

export interface FinalizeDeps {
  db: Db;
  queues: QueueFactory;
  logger: Logger;
}

/**
 * Records the client's claim that the upload landed and hands the check to a job.
 *
 * Returns the row as it stands — RECONCILING for a fresh finalize, READY for a repeat — and never
 * the verdict: only Cloudinary can give that, and no request handler may ask it (design §4.4).
 */
export const finalizeUploadedFile = async (
  deps: FinalizeDeps,
  input: { fileId: string; uploaderUserId: string },
): Promise<FileRecord> => {
  const record = await requestFinalize(deps.db, input);
  if (record.uploadState === 'READY') return record;

  const queue = deps.queues.producer<FinalizeUploadJob>(FILES_QUEUES.FINALIZE);

  /**
   * Clear any spent job FIRST, and catch ONLY this.
   *
   * The job id is the file id, which is what stops a double-submit queueing two reconciliations —
   * but BullMQ keeps a failed job for 30 days and `add` with an existing id is a silent no-op.
   * Without this remove, a finalize that exhausted its attempts could never be retried: every later
   * call would answer 202 and do nothing, until the abandoned sweep tombstoned a file that had
   * actually landed.
   *
   * `remove` refuses a job that is actively being worked, and that is the benign case — the
   * reconciliation the caller is asking for is already running — so it is logged and the enqueue
   * below is still attempted.
   */
  try {
    await queue.remove(record.id);
  } catch (error) {
    deps.logger.debug({ err: error, fileId: record.id }, 'files: finalize job is already in flight');
  }

  /**
   * NOT inside that try.
   *
   * `guardEnqueue` throws QueueUnavailableError when Redis is unreachable, precisely so an enqueue
   * during an outage fails rather than hanging. Swallowing it would answer 202 for work that will
   * never run — the same false acceptance this code path exists to prevent, arriving through the
   * error handler instead of through BullMQ's deduplication.
   */
  await queue.add('finalize', { fileId: record.id }, { jobId: record.id });
  return record;
};
