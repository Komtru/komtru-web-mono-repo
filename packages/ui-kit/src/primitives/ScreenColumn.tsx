/**
 * The column a flow screen sits in. The reference draws these flows on mobile web only, so a wider
 * window gets the same column, centred, rather than a desktop layout nobody drew.
 */
export function ScreenColumn({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <div className="mx-auto w-full max-w-[480px]">{children}</div>;
}

/**
 * The column a screen that lays out its own columns sits in: the phone's 480px, 760px on a tablet,
 * and the whole content area on a desktop, where the screen's own grid takes over.
 *
 * Pair it with `RAIL_COLUMNS`. `ScreenColumn` is the other choice and they are not interchangeable:
 * that one keeps a flow screen in a readable 480px at every width, which is right for a screen the
 * reference only ever drew for mobile web and wrong for one that has a second column to give.
 */
export function WideColumn({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <div className="mx-auto w-full max-w-[480px] md:max-w-[760px] lg:max-w-none">{children}</div>;
}

/**
 * The grid a two-column screen uses: the content, then a rail beside it from `md` up.
 *
 * It lives here, as one string, because two different things have to agree on it — the frame that
 * lays out the loaded screen, and the skeleton that stands in for that screen while it loads. If
 * each wrote its own template they would drift, and the drift is invisible in the worst way: the
 * loading state would predict one layout and the arriving content would be another, so every load
 * would end in a jump. A skeleton's whole job is to be the shape of what is coming.
 */
export const RAIL_COLUMNS =
  'md:grid md:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] md:items-start md:gap-[20px] lg:gap-[28px]';
