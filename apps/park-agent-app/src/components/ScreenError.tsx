'use client';

import { Button, EmptyState } from '@komtru/ui-kit';
import { useOnline } from '../queue/ActionProvider';

/**
 * The error and offline state every data-backed screen shares: "offline" when the phone says it has no line,
 * "couldn't load" when it does, and the same way out — try again. What the agent has already logged is safe
 * either way, because writes wait in the queue.
 */
export function ScreenError({
  what,
  onRetry,
}: {
  /** The thing that did not load, lower case: "the handover log". */
  what: string;
  onRetry: () => void;
}): React.JSX.Element {
  const online = useOnline();
  return (
    <EmptyState
      tone="error"
      title={online ? `We couldn't load ${what}` : "You're offline"}
      body={
        online
          ? 'Try again in a moment. Nothing you have logged is lost.'
          : `Loads when you have a line. What you log meanwhile is kept and sent later.`
      }
      action={
        <Button type="button" onClick={onRetry}>
          Try again
        </Button>
      }
    />
  );
}
