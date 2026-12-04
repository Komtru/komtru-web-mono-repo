'use client';

import { Banner } from '@komtru/ui-kit';
import type { ActionState } from '../queue/action-center';

/**
 * The honest receipt for one submitted action. The wording is the contract: "saved" and "recorded" belong to
 * `confirmed` alone, because that is the only state in which the server has said so.
 */
export function ActionStatus({
  action,
  what,
  note,
}: {
  action: ActionState;
  /** Past-tense subject, for example "The arrival". */
  what: string;
  /** Said under a queued or retrying action, for what is at stake while it waits. */
  note?: string;
}): React.JSX.Element | null {
  switch (action.status) {
    case 'queued':
      return (
        <Banner tone="warning" title="Waiting to send">
          {what} is on this phone and has not reached Komtru yet. It will send by itself when you have a line.
          Keep this screen or come back to it.
          {note === undefined ? '' : ` ${note}`}
        </Banner>
      );
    case 'retrying':
      return (
        <Banner tone="warning" title="Trying again">
          {what} has not reached Komtru yet. The connection is poor, so we keep trying.
          {note === undefined ? '' : ` ${note}`}
        </Banner>
      );
    case 'confirmed':
      return (
        <Banner tone="success" title="Recorded by Komtru">
          {what} is recorded.
        </Banner>
      );
    case 'rejected':
      return (
        <Banner tone="risk" title={action.failure?.title ?? 'Komtru did not accept it'}>
          {action.failure?.detail ?? 'Nothing was recorded.'}
        </Banner>
      );
  }
}
