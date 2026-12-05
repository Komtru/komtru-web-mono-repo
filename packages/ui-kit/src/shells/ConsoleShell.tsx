import { cx } from '../primitives/cx.js';
import { FOCUS_RING } from '../primitives/focus.js';
import { type NavItem, soleCurrent } from './NavItem.js';
import { ShellBrand } from './ShellBrand.js';

export interface ConsoleShellProps {
  brandLabel?: string;
  brandIcon?: React.ReactNode;
  nav: readonly NavItem[];
  navLabel?: string;
  /**
   * Holds the rail collapsed at every width. Below `lg` it is collapsed regardless — TO-PA9 is the
   * reference's tablet state, "same left pane, collapsed to icons".
   */
  collapsed?: boolean;
  /** Below the rail, after `.ko-nav-divider` — where the reference's Collapse control sits. */
  navFooter?: React.ReactNode;
  /** `.ko-page-head` — what this screen is, in one line, and what can be done about it. */
  title: string;
  description?: string;
  actions?: React.ReactNode;
  children?: React.ReactNode;
  /**
   * What a destination is drawn as. Defaults to a plain `<a>`, which is a FULL PAGE LOAD per click:
   * a new JS context, an empty query cache, and every "who am I and what may I see" read done again
   * before the rail can be drawn.
   *
   * An app on a router hands its own link component in — `next/link` for ours — and navigation
   * becomes client-side. This package cannot import one itself: `next` is an optional peer, and a
   * shell that hard-required a router would stop rendering in Storybook and in a plain test.
   */
  linkAs?: React.ElementType;
}

/**
 * `.ko-dweb-shell` — the TrustOps console. A 228px rail at `lg`, the 68px icon rail below it.
 *
 * The section this shell comes from describes it as "180px sidebar, 24px content padding"; the rule
 * it actually ships is 228px and `24px 28px 28px`. The rule wins — it is what every TrustOps screen
 * is drawn against — and the prose is recorded in `DEVIATIONS.md`.
 *
 * Collapsing hides every label, so each destination carries its own accessible name and a `title`.
 * A rail of bare glyphs is unusable otherwise, and the reference's rule gives it neither.
 *
 * The ops sheet carries its own breakpoints — it collapses the rail at `max-width:900px` and stacks
 * the page head at `max-width:640px`. The ticket's scale wins (`lg` 1024, `sm` 640), so the rail
 * collapses 124px later than the drawing does and the page head stacks one pixel earlier.
 */
export function ConsoleShell({
  brandLabel = 'Komtru Ops',
  brandIcon,
  nav,
  navLabel = 'Console sections',
  collapsed = false,
  navFooter,
  title,
  description,
  actions,
  children,
  linkAs: Link = 'a',
}: ConsoleShellProps): React.JSX.Element {
  const current = soleCurrent(nav, 'ConsoleShell');
  // One conditional, read four times: the rail is collapsed below `lg` always, and at `lg` too when
  // a person has collapsed it. Writing the breakpoint per element is how the four drift apart.
  const expandsAtLg = !collapsed;
  const labelClass = cx('hidden', expandsAtLg && 'lg:inline');

  return (
    <div className="flex min-h-dvh items-stretch">
      <aside
        className={cx(
          'flex w-[68px] shrink-0 grow-0 basis-[68px] flex-col gap-[2px] border-r-[1px] border-r-border-hairline bg-surface-primary pt-[18px] pr-[10px] pb-[14px] pl-[10px]',
          'transition-[width,flex-basis] duration-[180ms] ease-[ease] motion-reduce:transition-none',
          expandsAtLg && 'lg:w-[228px] lg:basis-[228px]',
        )}
      >
        <ShellBrand
          label={brandLabel}
          icon={brandIcon}
          className={cx(
            'h-[36px] gap-[9px] pt-0 pr-[10px] pb-[14px] pl-[10px] text-[11px] font-extrabold whitespace-nowrap',
            expandsAtLg ? 'justify-center lg:justify-start' : 'justify-center',
          )}
          labelClassName={labelClass}
        />
        <nav aria-label={navLabel} className="flex flex-col gap-[2px]">
          {nav.map((item, index) => {
            const active = index === current;
            const itemClass = cx(
              'flex min-h-[36px] items-center gap-[10px] rounded-[7px] px-0 py-0 text-[10px] whitespace-nowrap',
              active ? 'bg-trust-indigo-soft font-bold text-midnight-text' : 'text-slate',
              // Only when it is not the current destination: Tailwind emits `hover:` after the base
              // utilities, so a hover background on the active item would beat its indigo pill —
              // the reverse of the reference, where `:hover` is declared before `.active`.
              !active && 'hover:bg-surface-secondary',
              expandsAtLg ? 'justify-center lg:justify-start lg:px-[10px]' : 'justify-center',
              FOCUS_RING,
            );
            const content = (
              <>
                <span
                  aria-hidden
                  className="inline-flex h-[16px] w-[16px] min-w-[16px] items-center justify-center stroke-current"
                >
                  {item.icon}
                </span>
                <span className={labelClass}>{item.label}</span>
              </>
            );

            return item.href === undefined ? (
              <button
                key={item.label}
                type="button"
                title={item.label}
                aria-label={item.label}
                aria-current={active ? 'page' : undefined}
                onClick={item.onSelect}
                className={itemClass}
              >
                {content}
              </button>
            ) : (
              <Link
                key={item.label}
                href={item.href}
                title={item.label}
                aria-label={item.label}
                aria-current={active ? 'page' : undefined}
                className={itemClass}
              >
                {content}
              </Link>
            );
          })}
        </nav>
        {navFooter !== undefined && (
          <>
            <div aria-hidden className="mt-[10px] mr-[8px] mb-[10px] ml-[8px] h-[1px] bg-border-hairline" />
            {navFooter}
          </>
        )}
      </aside>

      <main className="min-w-0 flex-1 bg-surface-primary p-[20px] lg:pt-[24px] lg:pr-[28px] lg:pb-[28px] lg:pl-[28px]">
        <header className="mb-[18px] flex flex-col items-stretch justify-between gap-[20px] sm:flex-row sm:items-start">
          <div>
            {/* The shell owns the page's one top-level heading: a console screen's title is the
                page, and leaving it to the body is how two h1s end up on one screen. */}
            <h1 className="m-0 text-[19px] leading-[1.2]">{title}</h1>
            {description !== undefined && (
              <p className="mt-[5px] mr-0 mb-0 ml-0 text-[10px] text-slate">{description}</p>
            )}
          </div>
          {actions}
        </header>
        {children}
      </main>
    </div>
  );
}
