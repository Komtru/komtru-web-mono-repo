import type { Metadata } from 'next';
import { NotificationsScreen } from '../../../../src/account/notifications/NotificationsScreen';
import { AccountScreen } from '../../../../src/shell/AccountScreen';

export const metadata: Metadata = { title: 'Notifications' };

/** Per request: the rail and the mode are facts about the person signed in. */
export const dynamic = 'force-dynamic';

/**
 * NP1 (F-046): what Komtru may tell you, and how.
 *
 * The Account rail has carried this row since the shell was built, and it has opened a 404 ever
 * since — the backend's `/notification-preferences` pair has existed since M11 §4.4 with nothing
 * calling it, so every account has run on the defaults with no way to change one.
 */
export default function NotificationsPage(): React.JSX.Element {
  return (
    <AccountScreen section="notifications">
      <NotificationsScreen />
    </AccountScreen>
  );
}
