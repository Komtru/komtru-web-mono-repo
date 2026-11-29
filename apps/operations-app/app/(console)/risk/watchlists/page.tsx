import type { Metadata } from 'next';
import { Watchlists } from '../../../../src/risk/Watchlists';

export const metadata: Metadata = { title: 'Watchlists & blocklists' };

export default function Page(): React.JSX.Element {
  return <Watchlists />;
}
