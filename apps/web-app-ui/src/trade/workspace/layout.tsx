// What the tablet and desktop drawings of the deliver-and-inspect screens share (F-069, F-073).
import { LoadingRail, Skeleton, WideColumn } from '@komtru/ui-kit';
import type { Viewport } from './viewport';

/**
 * The column a trade screen sits in: the phone's 480px, a 760px column on a tablet, and the whole content area on a
 * desktop, where the screen lays out its own columns. The same widths as `ProposeWorkspace`.
 *
 * It is `ui-kit`'s `WideColumn` under the name the trade screens call it by. The widths moved there when the Trust
 * Passport (DX-08) needed the same column and was not a trade screen; keeping one definition is the point, because
 * two copies of a breakpoint drift silently and the drift only shows at a width nobody tests.
 */
export const TradeColumn = WideColumn;

/**
 * The reference's `.dweb-panel`: a hairline card with a small heading, used for each block of a wide screen. It is a
 * plain group, not a landmark: a screen of five panels would be five regions, and the heading already names it.
 * Anything with its own heading inside draws it one level down (`as="h3"`).
 */
export function Panel({
  title,
  action,
  children,
  id,
  className = '',
}: {
  title: string;
  /** Something at the heading's right edge, such as "View all". */
  action?: React.ReactNode;
  children: React.ReactNode;
  /** Lets a control that shows this panel name it (`aria-controls`). */
  id?: string;
  className?: string;
}): React.JSX.Element {
  return (
    <div
      {...(id === undefined ? {} : { id })}
      className={`min-w-0 rounded-md border border-solid border-border-hairline bg-surface-primary p-[16px] ${className}`}
    >
      <div className="mb-[10px] flex items-baseline justify-between gap-[8px]">
        <h2 className="m-0 text-[13px] font-semibold text-midnight-text">{title}</h2>
        {action}
      </div>
      {children}
    </div>
  );
}

/**
 * How the workspace divides its width, by viewport.
 *
 * One string per width, in one place, because two things have to agree on it: `Workspace`, which
 * lays out the loaded trade, and `WorkspaceSkeleton`, which stands in for it while the trade is
 * read. A skeleton whose columns fall in different places from the content's is still a jump —
 * only a subtler one than a narrow column snapping wide — so the two cannot be allowed to drift.
 */
export function workspaceGrid(viewport: Viewport): string {
  return viewport === 'desktop'
    ? 'grid grid-cols-[260px_minmax(0,1fr)_300px] items-start gap-[20px]'
    : viewport === 'tablet'
      ? 'grid grid-cols-[240px_minmax(0,1fr)] items-start gap-[16px]'
      : 'mx-auto w-full max-w-[480px]';
}

/**
 * The workspace, before the trade it shows has been read.
 *
 * The viewport is not data — it is readable before any request lands — so unlike the shape of the
 * trade itself, the number of columns is knowable here, and the skeleton draws the real ones: the
 * trade list, the trade, and on a desktop the proof rail beside it.
 *
 * It cannot know everything. `/trade/:id` resolves to this workspace for a trade being carried out
 * and to `ProposeWorkspace` for one still being agreed, and which of the two is coming is in the
 * read. The workspace is the common case and the one whose columns are fixed, so it is what the
 * skeleton promises.
 */
export function WorkspaceSkeleton({ viewport }: { viewport: Viewport }): React.JSX.Element {
  const wide = viewport !== 'mobile';
  return (
    <div role="status" aria-label="Loading the trade" aria-busy="true" className={workspaceGrid(viewport)}>
      {wide && (
        <div className="min-w-0 rounded-md border border-solid border-border-hairline bg-surface-primary p-[16px]">
          <Skeleton width="w60" className="mb-[12px]" />
          <Skeleton width="full" lines={3} />
        </div>
      )}
      <div className="min-w-0">
        <Skeleton width="full" lines={4} />
      </div>
      {viewport === 'desktop' && <LoadingRail />}
    </div>
  );
}
