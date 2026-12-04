// `park.custody-ageing` (T-093): opens a `CUSTODY` case for a parcel that has sat at one step in
// Park custody longer than `park.custody_ageing_hours`.
//
// Hourly, because the threshold is measured in whole hours and a parcel is not more urgent at :15
// than at :45. The work is idempotent — `registerCase` is keyed on the parcel and the ageing bucket —
// so a second worker, a retried occurrence or an occurrence that ran twice costs nothing. Registered
// by the module and run only by the worker process.
import type { ScheduledJob } from '../../../platform/scheduler/registry.js';
import { sweepAgeingParcels } from '../services/parcel.service.js';
import type { Db } from '../../../db/index.js';

export interface AgeingJobDeps {
  db: Db;
  /** `park.custody_ageing_hours` from the settings catalogue, read per run, not pinned at boot. */
  ageingHours: () => Promise<number>;
  now: () => Date;
}

export const ageingJob = (deps: () => AgeingJobDeps): ScheduledJob => ({
  name: 'park.custody-ageing',
  cron: '0 * * * *',
  description: 'Flag parcels ageing in Park custody for TrustOps',
  handler: async () => {
    const { db, ageingHours, now } = deps();
    await sweepAgeingParcels(db, { ageingHours: await ageingHours(), now: now() });
  },
});
