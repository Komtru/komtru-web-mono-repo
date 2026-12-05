// T-162's decisions, as plain functions: what each stage is called, which action it offers, what the
// line looks like from where the package is standing, and what each refusal says. The screens draw
// these; the tests read them.
//
// The pipeline itself is NOT restated here. `PACKAGE_PIPELINE` and `PACKAGE_ADVANCE_TARGETS` come
// from `@komtru/shared-types`, which the backend's `domain/package.ts` is also compared against — a
// fourth copy of the list is how one of the three codebases ends up a stage behind.
import { ProblemError } from '@komtru/api-client';
import type { LogisticsPackage, LogisticsPackageEvent } from '@komtru/api-client';
import {
  PACKAGE_ADVANCE_TARGETS,
  PACKAGE_CONTACT_STAGE,
  PACKAGE_CONTACT_STEPS,
  PACKAGE_PIPELINE,
  PACKAGE_STATUSES,
  type PackageAdvanceTarget,
  type PackageContactStep,
  type PackagePlace,
  type PackageStatus,
} from '@komtru/shared-types';
import type { BannerTone, ChipTone } from '@komtru/ui-kit';

export const STATUS_LABEL: Record<PackageStatus, string> = {
  REQUESTED: 'Requested',
  ACCEPTED: 'Accepted',
  REJECTED: 'Rejected',
  PICKED_UP: 'Picked up',
  PACKAGED: 'Packaged',
  SHIPPED: 'Shipped',
  DELIVERED: 'Delivered',
};

/**
 * One tone per stage, read as "is anything owed here?": a request waiting on an answer and a package
 * waiting on a courier are `awaiting`/`verifying`, a refusal is `risk`, and arrival is `verified`.
 */
export const STATUS_CHIP: Record<PackageStatus, ChipTone> = {
  REQUESTED: 'awaiting',
  ACCEPTED: 'verifying',
  REJECTED: 'risk',
  PICKED_UP: 'verifying',
  PACKAGED: 'verifying',
  SHIPPED: 'protected',
  DELIVERED: 'verified',
};

/** The list filter. One choice, never several: a package holds exactly one status. */
export type StatusFilter = PackageStatus | 'ALL';

export const STATUS_FILTER_OPTIONS: readonly { value: StatusFilter; label: string }[] = [
  { value: 'ALL', label: 'Every status' },
  ...PACKAGE_STATUSES.map((status) => ({ value: status, label: STATUS_LABEL[status] })),
];

export const isStatusFilter = (value: string): value is StatusFilter =>
  value === 'ALL' || (PACKAGE_STATUSES as readonly string[]).includes(value);

/** Nothing moves out of these. A rejected package is as finished as a delivered one. */
export const isTerminal = (status: PackageStatus): boolean => status === 'REJECTED' || status === 'DELIVERED';

/** The one stage after this one, or null at the end of the line and off it (a rejection). */
export function nextStage(status: PackageStatus): PackageStatus | null {
  const at = (PACKAGE_PIPELINE as readonly PackageStatus[]).indexOf(status);
  if (at === -1) return null;
  return (PACKAGE_PIPELINE as readonly PackageStatus[])[at + 1] ?? null;
}

export type PackageAction =
  | { kind: 'accept' }
  | { kind: 'reject' }
  | { kind: 'advance'; to: PackageAdvanceTarget }
  | { kind: 'deliver' };

const isAdvanceTarget = (status: PackageStatus): status is PackageAdvanceTarget =>
  (PACKAGE_ADVANCE_TARGETS as readonly PackageStatus[]).includes(status);

/**
 * What this stage offers, derived from the pipeline rather than listed: a screen that hard-coded the
 * pairs would need editing the day a stage is added, and would disagree with the backend until it was.
 *
 * `REQUESTED` is the only fork — accept or refuse. Everything after it is "the next stage, and only
 * the next stage", which is `advance` while that stage is one the advance endpoint takes and
 * `deliver` for the last step, which is its own endpoint because it is what tells the trade it arrived.
 */
export function actionsFor(status: PackageStatus): readonly PackageAction[] {
  if (status === 'REQUESTED') return [{ kind: 'accept' }, { kind: 'reject' }];
  const next = nextStage(status);
  if (next === null) return [];
  if (next === 'DELIVERED') return [{ kind: 'deliver' }];
  return isAdvanceTarget(next) ? [{ kind: 'advance', to: next }] : [];
}

export const ACTION_LABEL = (action: PackageAction): string => {
  switch (action.kind) {
    case 'accept':
      return 'Accept';
    case 'reject':
      return 'Reject';
    case 'deliver':
      return 'Mark delivered';
    default:
      return `Mark ${STATUS_LABEL[action.to].toLowerCase()}`;
  }
};

/** m2 §5b: the company hands over a real tracking number before a package counts as shipped. */
export const requiresTracking = (action: PackageAction): boolean =>
  action.kind === 'advance' && action.to === 'SHIPPED';

// ── what the courier is told, and when (owner decision, 2026-12-05) ──────────────────────────────

/** "Ikeja, Lagos", or null for a snapshot whose city the catalog no longer knows. */
export function placeSummary(place: PackagePlace): string | null {
  const parts = [place.city, place.state].filter((part): part is string => part !== null);
  return parts.length === 0 ? null : parts.join(', ');
}

/**
 * An address as a courier reads it: street, then landmark, then the city. Empty on the board — the
 * backend sends nulls there, and the screen draws what it was sent rather than deciding for itself.
 */
export function addressLines(place: PackagePlace): string[] {
  return [place.streetLine, place.landmark, placeSummary(place)].filter(
    (line): line is string => line !== null && line.length > 0,
  );
}

/** "Ikeja → Jos", the one line a board row needs to decide whether the job is worth taking. */
export function routeSummary(item: Pick<LogisticsPackage, 'pickup' | 'delivery'>): string | null {
  const from = placeSummary(item.pickup);
  const to = placeSummary(item.delivery);
  if (from === null && to === null) return null;
  return `${from ?? 'Unknown'} → ${to ?? 'Unknown'}`;
}

/**
 * Which number this stage offers, or null — derived from `PACKAGE_CONTACT_STAGE` rather than listed,
 * so the button appears exactly where the backend will answer and nowhere else.
 */
export function contactStepFor(status: PackageStatus): PackageContactStep | null {
  return PACKAGE_CONTACT_STEPS.find((step) => PACKAGE_CONTACT_STAGE[step] === status) ?? null;
}

export const CONTACT_LABEL: Record<PackageContactStep, string> = {
  PICKUP: 'the seller',
  DELIVERY: 'the buyer',
};

const STAMPS: Record<PackageStatus, keyof LogisticsPackage> = {
  REQUESTED: 'requestedAt',
  ACCEPTED: 'acceptedAt',
  REJECTED: 'rejectedAt',
  PICKED_UP: 'pickedUpAt',
  PACKAGED: 'packagedAt',
  SHIPPED: 'shippedAt',
  DELIVERED: 'deliveredAt',
};

/** When this package reached that stage, or null if it never did. */
export function stampFor(item: LogisticsPackage, status: PackageStatus): string | null {
  const value = item[STAMPS[status]];
  return typeof value === 'string' ? value : null;
}

export interface Stage {
  status: PackageStatus;
  label: string;
  at: string | null;
  /** `done` is behind us, `current` is where the package stands, `ahead` has not happened. */
  state: 'done' | 'current' | 'ahead';
}

/**
 * The whole line, always, with the package's own position on it. A rejected package is not on the
 * line at all (it left at `REQUESTED`), so every stage after the request reads `ahead` and the screen
 * draws the refusal beside it rather than pretending the walk is still open.
 */
export function pipelineStages(item: LogisticsPackage): Stage[] {
  return PACKAGE_PIPELINE.map((status) => {
    const at = stampFor(item, status);
    return {
      status,
      label: STATUS_LABEL[status],
      at,
      state: status === item.status ? 'current' : at === null ? 'ahead' : 'done',
    };
  });
}

const STAMP_FORMAT = new Intl.DateTimeFormat('en-NG', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Africa/Lagos',
});

export const formatStamp = (iso: string): string => STAMP_FORMAT.format(new Date(iso));

export interface HistoryLine {
  id: string;
  title: string;
  detail: string;
}

/**
 * The backend's append-only trail, as timeline lines. Oldest first, which is the order it arrives in
 * and the order the story reads in. A note is the company's own words (the rejection reason), so it
 * is shown as given.
 */
export const historyEvents = (events: readonly LogisticsPackageEvent[]): HistoryLine[] =>
  events.map((event) => ({
    id: event.id,
    title: STATUS_LABEL[event.toStatus],
    detail:
      event.note === null ? formatStamp(event.createdAt) : `${formatStamp(event.createdAt)} · ${event.note}`,
  }));

// ── the two forms' own rules, copied from the contracts they post to ──────────────────────────────
// Checked here so a person is told before the request goes out, and told the same thing the server
// would have said. The server still decides: `fieldMessage` renders its answer when it disagrees.

export function rejectionReasonError(raw: string): string | null {
  const value = raw.trim();
  if (value.length < 3) return 'Say why in a few words — the seller reads this.';
  return value.length > 500 ? 'Keep the reason under 500 characters.' : null;
}

export function trackingNumberError(raw: string): string | null {
  const value = raw.trim();
  if (value.length < 3) return 'Enter the tracking number the buyer will follow it by.';
  return value.length > 80 ? 'Keep the tracking number under 80 characters.' : null;
}

// ── refusals ──────────────────────────────────────────────────────────────────────────────────────

export interface Notice {
  tone: BannerTone;
  title: string;
  body: string;
}

const isStatus = (value: unknown): value is PackageStatus =>
  typeof value === 'string' && (PACKAGE_STATUSES as readonly string[]).includes(value);

export interface TransitionFacts {
  from: PackageStatus | undefined;
  to: PackageStatus | undefined;
  next: PackageStatus | null;
}

/**
 * The `{from, to, next}` the backend hangs on an `INVALID_TRANSITION`.
 *
 * They are RFC 9457 **extension members**, written at the top level of the problem document — not
 * under a `meta` object. `ReceivedProblem` is a loose object, so they survive parsing as they were
 * sent, and each one is re-checked here rather than trusted: this is a payload from the network.
 */
export function transitionFacts(error: unknown): TransitionFacts | null {
  if (!(error instanceof ProblemError) || error.code !== 'INVALID_TRANSITION') return null;
  const problem = error.problem as Record<string, unknown>;
  return {
    from: isStatus(problem['from']) ? problem['from'] : undefined,
    to: isStatus(problem['to']) ? problem['to'] : undefined,
    next: isStatus(problem['next']) ? problem['next'] : null,
  };
}

/**
 * What the server said about one field, so a 422 lands under the input that caused it.
 *
 * The backend sends these as `errors: [{path, message}]` (RFC 9457's own spelling, written by
 * `platform/errors.ts`). `issues` is read too, for a future server that renames them, because a
 * message shown under the wrong field is worse than none.
 */
export function fieldMessage(error: unknown, path: string): string | undefined {
  if (!(error instanceof ProblemError)) return undefined;
  const problem = error.problem as Record<string, unknown>;
  for (const key of ['errors', 'issues']) {
    const list = problem[key];
    if (!Array.isArray(list)) continue;
    for (const entry of list as unknown[]) {
      if (typeof entry !== 'object' || entry === null) continue;
      const { path: at, message } = entry as { path?: unknown; message?: unknown };
      if (at === path && typeof message === 'string') return message;
    }
  }
  return undefined;
}

/**
 * What a refused action says. Never the raw code, and never a dead end: an out-of-order move names
 * the stage the package actually holds, because the screen the person was looking at is the thing
 * that was wrong.
 */
export function packageProblemNotice(error: unknown): Notice {
  const code = error instanceof ProblemError ? error.code : undefined;
  switch (code) {
    case 'INVALID_TRANSITION': {
      const facts = transitionFacts(error);
      const from = facts?.from === undefined ? 'further along' : STATUS_LABEL[facts.from];
      const next = facts?.next ?? null;
      return {
        tone: 'warning',
        title: 'This package has already moved on',
        body:
          next === null
            ? `It is ${from}, which is the end of it — nothing else can be recorded against it. We have refreshed the screen.`
            : `It is ${from} now, so the next step is ${STATUS_LABEL[next]}. We have refreshed the screen; try again from there.`,
      };
    }
    case 'VALIDATION_FAILED':
      return {
        tone: 'risk',
        title: 'Check what you entered',
        body:
          error instanceof ProblemError && typeof error.problem.detail === 'string'
            ? error.problem.detail
            : 'The platform would not take that. Correct the highlighted field and try again.',
      };
    case 'CONTACT_NOT_AVAILABLE':
      return {
        tone: 'warning',
        title: 'Not at that step',
        body: 'Komtru shows the seller’s number while a package is waiting to be collected, and the buyer’s while it is out for delivery. This one has moved on; we have refreshed the screen.',
      };
    case 'COMPANY_DISABLED':
      return {
        tone: 'warning',
        title: 'Your company is disabled',
        body: 'Komtru has disabled this company, so nothing can be recorded against a package. Contact Komtru support to have it enabled again.',
      };
    case 'NOT_FOUND':
      return {
        tone: 'warning',
        title: 'That package is not here',
        body: 'It is not one of your company’s packages, or it never existed. Go back to the list.',
      };
    case 'FORBIDDEN':
      return {
        tone: 'risk',
        title: 'You cannot change this package',
        body: 'Your account is not allowed to record this. Ask an admin at your company.',
      };
    case 'RATE_LIMITED':
      return {
        tone: 'warning',
        title: 'Too many at once',
        body: 'Wait a moment, then try again.',
      };
    default:
      return {
        tone: 'risk',
        title: 'That did not go through',
        body: 'Nothing was recorded. Check your connection and try again.',
      };
  }
}
