// A package (m2 §3, §6): one row per company-handled trade, and the pipeline it walks.
//
// The pipeline is one line and there are no branches in it except the rejection, which is why this
// file is a lookup table rather than a graph: REQUESTED is accepted or rejected, and everything
// after that is "the next stage, and only the next stage". An invalid jump is decided here and
// nowhere else (backend-api/CLAUDE.md: never by an `if` in a controller).
//
// The two lists are shared-types', not this file's: three codebases name these statuses (the
// column, the portal's chips, the console's filter) and a fourth copy is how one of them ends up a
// stage behind. `PACKAGE_STATUSES` is in the Postgres enum's own order, which migration 0057 fixed
// and Postgres can only append to; `PACKAGE_PIPELINE` is the order that means something.
//
// A rejection is not on the pipeline: it leaves the line entirely, and a retry is a **new row**
// against another company — which `logistics_packages_trade_live_uidx` (T-085) is what makes
// possible, by allowing at most one non-`REJECTED` package per trade.
import { PACKAGE_PIPELINE, PACKAGE_STATUSES, type PackageStatus } from '@komtru/shared-types';
import { ApiError } from '../../../platform/errors.js';

export { PACKAGE_PIPELINE, PACKAGE_STATUSES, type PackageStatus };

/** Nothing moves out of these. A rejected package is as finished as a delivered one. */
export const TERMINAL_PACKAGE_STATUSES = ['REJECTED', 'DELIVERED'] as const;

export const isLivePackage = (status: PackageStatus): boolean =>
  !(TERMINAL_PACKAGE_STATUSES as readonly PackageStatus[]).includes(status);

/** The three stages `POST /logistics/packages/:id/advance` may ask for. Accept, reject and deliver
 * are their own endpoints because each does something besides moving the row. */
export const advanceTargets = ['PICKED_UP', 'PACKAGED', 'SHIPPED'] as const;
export type AdvanceTarget = (typeof advanceTargets)[number];

/** The one stage after this one, or null at the end of the line and at a rejection. */
export function nextPackageStatus(from: PackageStatus): PackageStatus | null {
  const at = (PACKAGE_PIPELINE as readonly PackageStatus[]).indexOf(from);
  if (at === -1) return null;
  return (PACKAGE_PIPELINE as readonly PackageStatus[])[at + 1] ?? null;
}

/**
 * May this package move from `from` to `to`? Exactly the next stage, plus the rejection a
 * `REQUESTED` package can take instead of being accepted.
 *
 * A move to the status the package is already in is **false**, deliberately: the callers answer a
 * repeat by returning the package untouched (idempotence), which is a different thing from the
 * state machine permitting a self-transition, and keeping them apart is what stops a second
 * `SHIPPED` writing a second status event and a second `BEGIN_CUSTODY`.
 */
export const canTransitionPackage = (from: PackageStatus, to: PackageStatus): boolean =>
  (from === 'REQUESTED' && to === 'REJECTED') || nextPackageStatus(from) === to;

/** m2 §5b: the company must hand over a real tracking number before a package counts as shipped. */
export const requiresTrackingNumber = (to: PackageStatus): boolean => to === 'SHIPPED';

export function invalidPackageTransition(from: PackageStatus, to: PackageStatus): ApiError {
  const next = nextPackageStatus(from);
  return new ApiError(
    409,
    'INVALID_TRANSITION',
    'This package has already moved on',
    next === null
      ? `This package is ${from}, which is the end of it. Nothing else can be recorded against it.`
      : `This package is ${from}. The next step is ${next}, not ${to}.`,
    undefined,
    { from, to, next },
  );
}
