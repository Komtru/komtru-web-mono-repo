import { Skeleton } from './Skeleton.js';
import { SPLIT_COLUMNS, ScreenColumn } from './ScreenColumn.js';

/**
 * The shape the screen will be when it arrives.
 *
 * A skeleton is a promise about layout, and until F-070 this one always promised a 390px phone:
 * `LoadingScreen` wrapped itself in `ScreenColumn`, so every loading state in the app was 480px
 * wide no matter what it was loading into — including the screens that DO have a desktop layout.
 * Those loaded as a narrow column of lines and then jumped to two full-width columns, which is
 * the one thing a skeleton exists to prevent. Worse, the column was imposed from the inside: a
 * frame that had already measured its own content area had that measurement silently overridden.
 */
export type LoadingShape =
  /** A flow screen, drawn for a phone and centred at any width. The default; nothing moves. */
  | 'column'
  /** Fill whatever the frame already measured, rather than clamping it back to 480px. */
  | 'wide'
  /** Content with a rail beside it from `md` up — `SPLIT_COLUMNS`, the same grid the frame uses. */
  | 'split';

/** What a screen shows while its data is on the way: the shape of the page, not a spinner. */
export function LoadingScreen({
  label,
  shape = 'column',
}: {
  label: string;
  shape?: LoadingShape;
}): React.JSX.Element {
  const body = (
    <div role="status" aria-label={label} aria-busy="true">
      {shape === 'split' ? (
        <div className={SPLIT_COLUMNS}>
          <div className="min-w-0">
            <Skeleton width="full" lines={4} />
          </div>
          <LoadingRail />
        </div>
      ) : (
        <Skeleton width="full" lines={4} />
      )}
    </div>
  );
  // Only `column` imposes a measure. The other two defer to the frame, which is the one place
  // that knows how wide this screen's content area actually is.
  return shape === 'column' ? <ScreenColumn>{body}</ScreenColumn> : body;
}

/**
 * The rail half of a loading screen, in the shape `RailBlock` draws it: a plain group on a phone, a
 * hairline panel from `md` up. Two lines rather than four — a rail is shorter than what it sits
 * beside, and a skeleton that claimed otherwise would overshoot the arriving content.
 *
 * Exported because two different things have to draw the same rail. `LoadingScreen`'s `split` shape
 * draws its own grid, which is right where the screen's frame has no second column of its own. But
 * a frame that DOES have one — the consumer app's `Frame`, with its `aside` — must be handed the
 * rail through that slot instead, or it clamps the skeleton to its one-column width and the load
 * ends in the jump the shape existed to prevent. Same rail either way, written once.
 */
export function LoadingRail(): React.JSX.Element {
  return (
    <div className="mt-[16px] min-w-0 md:mt-0 md:rounded-md md:border md:border-solid md:border-border-hairline md:bg-surface-primary md:p-[16px]">
      <Skeleton width="w40" className="mb-[12px]" />
      <Skeleton width="full" lines={2} />
    </div>
  );
}
