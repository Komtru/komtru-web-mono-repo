'use client';

// What the six delivery and evidence sheets (F-028) share: the frame with its way back to the trade, and the
// gate that reads the trade and says plainly when it cannot be read (loading, offline, not found) or when this
// side of the trade has no business on the screen (permission denied).
import type { TradeView } from '@komtru/api-client';
import { useTrade } from '@komtru/api-client/react';
import {
  ActionStack,
  Button,
  LoadFailed,
  LoadingRail,
  LoadingScreen,
  RAIL_COLUMNS,
  ScreenColumn,
  ScreenHeader,
} from '@komtru/ui-kit';
import { TradeColumn } from '../workspace/layout';
import { useOnline } from '../../shell/OfflineStatus';
import { LinkNotFound } from '../../system/LinkNotFound';
import { isProblem, problemMessage } from '../format';
import type { TradeRole } from '../workspace-state';

export const tradeHref = (id: string): string => `/trade/${id}`;

export function Frame({
  title,
  id,
  wide = false,
  fill = false,
  aside,
  asideLabel,
  children,
}: {
  title: string;
  id: string;
  /** Lets the screen use a tablet's and a desktop's width. The sheets are drawn for a phone and stay in its column. */
  wide?: boolean;
  /**
   * A wide screen that lays out its own columns (DX-38's three panels) takes the whole content area instead of the
   * 640px reading column a single-column wide screen is clamped to. Only meaningful with `wide` and no `aside`.
   */
  fill?: boolean;
  /**
   * The second column of a wide screen (DX-24, DX-25; owner direction 2026-11-22): beside the content from tablet up,
   * sticky, and after it on a phone, so the reading order is the same at every width. Only drawn when `wide`.
   */
  aside?: React.ReactNode;
  /** What the second column is called for assistive technology. */
  asideLabel?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  const Column = wide ? TradeColumn : ScreenColumn;
  const header = <ScreenHeader title={title} backHref={tradeHref(id)} backLabel="Back to the trade" />;
  if (wide && aside !== undefined) {
    return (
      <Column>
        {header}
        <div className={RAIL_COLUMNS}>
          <div className="min-w-0">{children}</div>
          <section
            {...(asideLabel === undefined ? {} : { 'aria-label': asideLabel })}
            className="mt-[16px] min-w-0 md:sticky md:top-[16px] md:mt-0"
          >
            {aside}
          </section>
        </div>
      </Column>
    );
  }
  if (wide) {
    // A wide screen with one column reads as a readable centred column, not a bar across a desktop window.
    return (
      <Column>
        {header}
        <div className={fill ? '' : 'mx-auto md:max-w-[640px]'}>{children}</div>
      </Column>
    );
  }
  return (
    <Column>
      {header}
      {children}
    </Column>
  );
}

/**
 * A `Frame` waiting for the read that fills it.
 *
 * Why this exists rather than `<Frame wide><LoadingScreen shape="rail" /></Frame>`: a wide frame
 * with NO `aside` deliberately clamps its single column to 640px, and that clamp is right — a wide
 * screen of one column should read as a column, not a bar across the window. But it is applied to
 * whatever the frame is given, so a skeleton handed in as ordinary children drew its two columns
 * inside the 640px clamp and then jumped to the full width the loaded screen uses. Measured at
 * 1280px before this existed: skeleton 638px, loaded screen 1052px.
 *
 * So the skeleton is passed through the frame's own `aside` slot instead. The grid, the gap and the
 * sticky rail are then literally the ones the content will arrive in, which is a stronger guarantee
 * than two places agreeing to use `RAIL_COLUMNS`: there is only one place.
 *
 * The rail is not given an `asideLabel`. It has nothing to name yet, and `LoadingScreen` already
 * announces the wait once — a second landmark would have a screen reader hear an empty region.
 */
export function LoadingFrame({
  title,
  id,
  label,
  rail,
}: {
  title: string;
  id: string;
  /** What is being waited for, announced once. */
  label: string;
  /** Whether the screen this is standing in for draws a second column. */
  rail: boolean;
}): React.JSX.Element {
  if (!rail) {
    return (
      <Frame title={title} id={id} wide>
        <LoadingScreen label={label} shape="wide" />
      </Frame>
    );
  }
  return (
    <Frame title={title} id={id} wide aside={<LoadingRail />}>
      <LoadingScreen label={label} shape="wide" />
    </Frame>
  );
}

/** A screen with nothing to offer this person here: the reason, and the way back. */
export function Refusal({
  id,
  title,
  why,
  wide = false,
}: {
  id: string;
  title: string;
  why: string;
  wide?: boolean;
}): React.JSX.Element {
  return (
    <Frame title={title} id={id} wide={wide}>
      <p role="status" className="mb-[14px] text-[12.5px] leading-[1.5] text-slate">
        {why}
      </p>
      <ActionStack>
        <Button asChild variant="secondary">
          <a href={tradeHref(id)}>Back to the trade</a>
        </Button>
      </ActionStack>
    </Frame>
  );
}

/** A failed read: in the words of the connection when the device is offline, the platform's otherwise. */
export function ReadFailed({
  error,
  noun,
  onRetry,
}: {
  error: unknown;
  noun: string;
  onRetry?: () => void;
}): React.JSX.Element {
  const online = useOnline();
  return (
    <LoadFailed
      title={online ? `Couldn’t load ${noun}` : 'You’re offline'}
      body={
        online
          ? problemMessage(error, 'Check your connection and try again.')
          : `We can’t reach Komtru to load ${noun}. It will load when you’re back online.`
      }
      {...(onRetry === undefined || isProblem(error, 'NOT_FOUND') ? {} : { onRetry })}
    />
  );
}

/**
 * A secondary read that failed (the shipment, a deadline) on a screen that can still show the rest: a line in the
 * words of the connection when the device is offline, and a retry either way.
 */
export function SubReadFailed({ noun, onRetry }: { noun: string; onRetry: () => void }): React.JSX.Element {
  const online = useOnline();
  return (
    <p role="alert" className="mb-[14px] text-[12px] text-risk-on-soft">
      {online
        ? `We couldn’t load ${noun}.`
        : `You’re offline, so we can’t load ${noun}. It will load when you’re back online.`}{' '}
      <button type="button" className="underline" onClick={onRetry}>
        Try again
      </button>
    </p>
  );
}

/**
 * Reads the trade and hands it to `children`. `role` limits the screen to one side of the trade; the other side
 * is told so, with no control to press.
 */
export function TradeGate({
  id,
  title,
  role,
  deniedWhy,
  wide = false,
  children,
}: {
  id: string;
  title: string;
  /** The screen draws in the wider frame when loaded, so its loading and refusal do too. */
  wide?: boolean;
  role?: TradeRole;
  deniedWhy?: string;
  children: (trade: TradeView) => React.ReactNode;
}): React.JSX.Element {
  const trade = useTrade(id);
  if (trade.isPending) {
    return (
      /* The skeleton takes the measure the frame just made, rather than clamping itself back to a
         phone column and then jumping wide when the trade lands. Every screen that asks this gate
         for `wide` draws a rail beside its content once loaded, so a wide gate predicts both. */
      wide ? (
        <LoadingFrame title={title} id={id} label="Loading the trade" rail />
      ) : (
        <Frame title={title} id={id}>
          <LoadingScreen label="Loading the trade" shape="column" />
        </Frame>
      )
    );
  }
  // SP-M19: a trade that is not there (or not this person's) is a dead link, and said so as one.
  if (trade.isError && isProblem(trade.error, 'NOT_FOUND')) return <LinkNotFound backHref="/trades" />;
  if (trade.isError) {
    return <ReadFailed error={trade.error} noun="this trade" onRetry={() => void trade.refetch()} />;
  }
  const view = trade.data;
  if (role !== undefined && view.yourRole !== role) {
    return (
      <Refusal
        id={id}
        title={title}
        wide={wide}
        why={deniedWhy ?? `Only the ${role === 'SELLER' ? 'seller' : 'buyer'} can use this screen.`}
      />
    );
  }
  return <>{children(view)}</>;
}
