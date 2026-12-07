import { cloneElement, isValidElement } from 'react';
import { cx } from './cx.js';
import { FOCUS_RING } from './focus.js';

/** The four button treatments the reference declares: `.btn-primary`, `-secondary`, `-ghost`, `-danger`. */
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

const BASE = `${FOCUS_RING} font-body font-semibold`;

/**
 * How wide the action is drawn.
 *
 * `column` is the default and is what the reference means by `width:100%`. The reference draws
 * these screens on a 390px phone, where "full width" and "a readable action" are the same thing;
 * on a desktop they stop being the same thing, and an uncapped `w-full` becomes a midnight bar
 * across the whole window. The reference never draws that: every desktop action it draws sits
 * inside a `.dweb-panel` or a 380px slide-over, so `width:100%` is always full width *of a bounded
 * block*. The cap restates that bound for the one case the reference never had to think about —
 * a screen with no desktop layout yet, whose action therefore inherits the whole content area.
 */
export type ButtonWidth = 'column' | 'auto' | 'full';

/**
 * The widest an action is ever drawn. It is the app's own phone column (`ScreenColumn`), so on
 * every screen that already sits in one the cap never binds and nothing moves.
 */
const COLUMN = 'w-full max-w-[480px]';

const WIDTHS: Record<ButtonWidth, string> = {
  column: COLUMN,
  // Sized to its label: a toolbar action, or a dashboard CTA that is one of several in a row.
  auto: 'w-auto',
  // Uncapped, for a caller that has measured its own container and wants the action to span it.
  full: 'w-full',
};

/** The treatment, without the width: that is one branch per value, not a base plus an override. */
const VARIANTS: Record<ButtonVariant, string> = {
  // .btn-primary — midnight fill, white label. The one action a screen is really for.
  primary: `${BASE} bg-midnight-text text-pure-white border-none rounded-sm py-[12px] px-[18px] text-[13.5px] cursor-pointer`,
  // .btn-secondary — 1.5px hairline outline; one less pixel of padding so both sit at the same height.
  secondary: `${BASE} bg-transparent text-midnight-text border-[1.5px] border-solid border-border-hairline rounded-sm py-[11px] px-[18px] text-[13.5px] cursor-pointer`,
  // .btn-ghost — an underlined inline link, used for "Forgot password?" and "Send a new code".
  ghost: `${BASE} bg-transparent border-none text-slate text-[12.5px] underline cursor-pointer p-0`,
  // .btn-danger — the destructive confirmation inside a sheet, never a screen's default action.
  danger: `${BASE} bg-risk text-pure-white border-none rounded-sm py-[11px] px-[18px] text-[13.5px] cursor-pointer`,
};

/** The ghost treatment is inline text in a sentence, so it has no width of its own to set. */
const widthOf = (variant: ButtonVariant, width: ButtonWidth): string | false =>
  variant !== 'ghost' && WIDTHS[width];

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  /** How wide to draw it. Defaults to `column` — see {@link ButtonWidth}. Ignored by `ghost`. */
  width?: ButtonWidth;
  /**
   * Lend the treatment to the single child element instead of rendering a `<button>`. The reference
   * draws every action as a `<button>` because it is a drawing; in a product, an action that
   * navigates is an `<a>` — it opens in a new tab, its address can be copied, and a screen reader
   * announces it as a link. Added in T-017 for the error and not-found screens' way out, and for
   * every screen ticket whose "Continue" is a navigation rather than a submit.
   */
  asChild?: boolean;
}

/** `onClick`, `onKeyDown`, …: both run, the child's first. */
function composeHandlers(
  lent: Record<string, unknown>,
  own: Record<string, unknown>,
): Record<string, unknown> {
  const composed: Record<string, unknown> = {};
  for (const [name, lentValue] of Object.entries(lent)) {
    if (!/^on[A-Z]/.test(name) || typeof lentValue !== 'function') continue;
    const ownValue = own[name];
    if (typeof ownValue !== 'function') {
      composed[name] = lentValue;
      continue;
    }
    composed[name] = (...args: unknown[]) => {
      (ownValue as (...a: unknown[]) => void)(...args);
      (lentValue as (...a: unknown[]) => void)(...args);
    };
  }
  return composed;
}

export function Button({
  variant = 'primary',
  width = 'column',
  className,
  type = 'button',
  disabled,
  asChild = false,
  ...rest
}: ButtonProps): React.JSX.Element {
  const classes = cx(
    VARIANTS[variant],
    widthOf(variant, width),
    disabled === true && 'opacity-55',
    className,
  );

  if (asChild) {
    const { children, ...lent } = rest;
    if (!isValidElement<Record<string, unknown>>(children)) {
      // A string, a fragment, two children: there is no single element to lend the treatment to,
      // and silently rendering a bare `<button>` instead would hide the mistake behind a control
      // that looks right and is the wrong element.
      throw new TypeError('Button asChild needs exactly one element child');
    }
    if (disabled === true) {
      // `disabled` is not an attribute an `<a>` has, so the treatment would dim a control that is
      // still perfectly clickable and announces nothing. Which element to render is the caller's.
      throw new TypeError('Button asChild cannot be disabled; render a disabled <button> instead');
    }
    // Every prop reaches the child, the way the name promises. Where both declare the same thing
    // the child wins — it is the more specific statement — except for handlers, which both run,
    // child first, so the element's own behaviour is never silently replaced.
    return cloneElement(children, {
      ...lent,
      ...children.props,
      ...composeHandlers(lent, children.props),
      // A `<button>` centres its label and an `<a>` does not, so a link drawn as a full-width
      // button would read left-aligned. The ghost treatment is inline text and keeps its own flow.
      className: cx(
        classes,
        variant !== 'ghost' && 'block text-center no-underline',
        children.props.className as string | undefined,
      ),
    });
  }

  return (
    <button
      {...rest}
      type={type}
      disabled={disabled}
      aria-disabled={disabled === true ? true : undefined}
      className={classes}
    />
  );
}
