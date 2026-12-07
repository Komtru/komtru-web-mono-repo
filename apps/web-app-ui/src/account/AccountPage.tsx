import { Skeleton } from '@komtru/ui-kit';

/**
 * An account section at every width (F-071, F-074; owner direction 2026-11-22: no phone-width column in the middle
 * of a desktop window). A phone keeps one column. From tablet up the section's groups flow into two balanced
 * columns, each group kept whole, so a settings screen reads like the reference's desktop account pages rather
 * than a phone screen floating in the space beside the Account rail.
 *
 * Each top-level child is one item in the flow: pass groups, banners and action rows as siblings, not wrapped in
 * a single element, or the whole screen becomes one unbreakable item.
 *
 * Pass `loading` instead of children while the section's data is on the way — see `LoadingGroups` for why the
 * skeleton belongs here rather than at the call site.
 */
export function AccountPage({
  header,
  loading,
  children,
}: {
  header: React.ReactNode;
  /** What is being waited for. Replaces the children with a skeleton shaped like this page's own flow. */
  loading?: string;
  children?: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="mx-auto w-full max-w-[480px] md:max-w-[760px] lg:max-w-[920px]">
      {header}
      <div className="md:columns-2 md:gap-x-[20px] [&>*]:break-inside-avoid">
        {loading === undefined ? children : <LoadingGroups label={loading} />}
      </div>
    </div>
  );
}

/**
 * What an account section shows while it loads.
 *
 * It is deliberately NOT `LoadingScreen`. That primitive draws either a 480px reading column or a
 * content-and-rail grid, and an account section is neither: it is groups flowing into two balanced
 * columns. Both of its shapes would therefore be a promise this page never keeps — `column` gives
 * the narrow-then-wide jump a skeleton exists to prevent, and `split` draws a hairline rail panel
 * that never arrives.
 *
 * So the skeleton is two ordinary items of the same flow, which is the one thing that cannot
 * mispredict: the browser balances them exactly as it will balance the real groups, and on a phone
 * they stack into one column exactly as the real groups do. It lives here because the flow lives
 * here — a call site that had to know about `columns-2` to position its own skeleton would be the
 * layout leaking out of the component that owns it.
 *
 * The lines are `aria-hidden` (`Skeleton` sets that), so the wait is announced once, by an element
 * with no shimmer of its own, rather than as a wall of empty boxes.
 */
function LoadingGroups({ label }: { label: string }): React.JSX.Element {
  return (
    <>
      <div role="status" aria-label={label} aria-busy="true" className="sr-only" />
      <LoadingGroup />
      <LoadingGroup />
    </>
  );
}

function LoadingGroup(): React.JSX.Element {
  return (
    <div className="mb-[18px]">
      <Skeleton width="w40" className="mb-[12px]" />
      <Skeleton width="full" lines={3} />
    </div>
  );
}
