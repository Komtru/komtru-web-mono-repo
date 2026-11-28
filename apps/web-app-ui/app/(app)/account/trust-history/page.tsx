import type { Metadata } from 'next';
import { MyPassport } from '../../../../src/passport/MyPassport';
import { AccountScreen } from '../../../../src/shell/AccountScreen';

export const metadata: Metadata = { title: 'My Trust Passport' };

/** Per request: the record is the person signed in's own. */
export const dynamic = 'force-dynamic';

/** Customer-6 (F-016): "what compounds after every trade". The Account row is "Trust history". */
export default function TrustHistoryPage(): React.JSX.Element {
  return (
    <AccountScreen section="trust-history">
      <MyPassport />
    </AccountScreen>
  );
}
