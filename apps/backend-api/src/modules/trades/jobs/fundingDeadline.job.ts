// `trades.funding-deadlines` (owner, 2026-12-05): expires an accepted trade whose 24-hour funding
// window closed with no payment. Every five minutes, the same resolution the module's other
// deadline sweeps run at, because the buyer is shown a countdown and a deadline that passes
// unenforced for an hour is a deadline the screen lied about. The work is in
// `sweepFundingDeadlines`, which is idempotent, so a second worker, a retried occurrence or an
// occurrence that ran twice does no harm. Registered by the module and run only by the worker.
import type { ScheduledJob } from '../../../platform/scheduler/registry.js';
import { sweepFundingDeadlines, type FundingDeadlineDeps } from '../services/fundingDeadline.service.js';

export const fundingDeadlineJob = (deps: () => FundingDeadlineDeps): ScheduledJob => ({
  name: 'trades.funding-deadlines',
  cron: '*/5 * * * *',
  description: 'Expire accepted trades whose funding window closed with no payment',
  handler: () => sweepFundingDeadlines(deps()),
});
