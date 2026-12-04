'use client';

import { OfflineBanner, QueuedActionNote } from '@komtru/ui-kit';
import { useActionSnapshot, useOnline } from '../queue/ActionProvider';

/**
 * Says what the connection is doing to the agent's work, in the words a counter needs. Offline: what is kept and
 * what is not yet true. Online with work waiting: that it is still on its way. Nothing otherwise.
 */
export function ConnectionBanner(): React.JSX.Element | null {
  const online = useOnline();
  const { pending, actions } = useActionSnapshot();
  const retrying = Object.values(actions).some((action) => action.status === 'retrying');

  if (!online) {
    return (
      <OfflineBanner>
        {pending > 0
          ? `${String(pending)} ${pending === 1 ? 'action is' : 'actions are'} kept on this phone and sent in order when you are back online. Komtru has not recorded ${pending === 1 ? 'it' : 'them'} yet.`
          : 'Anything you log is kept on this phone and sent in order when you are back online. Komtru has not recorded it until then.'}
      </OfflineBanner>
    );
  }
  if (pending > 0) {
    return (
      <QueuedActionNote>
        {retrying
          ? `Komtru is hard to reach. ${String(pending)} waiting to send; trying again.`
          : `Sending ${String(pending)} waiting ${pending === 1 ? 'action' : 'actions'}.`}
      </QueuedActionNote>
    );
  }
  return null;
}
