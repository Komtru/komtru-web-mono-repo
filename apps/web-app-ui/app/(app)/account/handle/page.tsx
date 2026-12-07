import type { Metadata } from 'next';
import { HandleScreen } from '../../../../src/account/handle/HandleScreen';
import { AccountScreen } from '../../../../src/shell/AccountScreen';

export const metadata: Metadata = { title: 'Your handle' };

/** Per request: the rail and the mode are facts about the person signed in. */
export const dynamic = 'force-dynamic';

/** F-016: claiming and changing the handle a Trust Passport URL is built from (M1 §6.1, §6.4). */
export default function HandlePage(): React.JSX.Element {
  return (
    <AccountScreen section="handle">
      <HandleScreen />
    </AccountScreen>
  );
}
