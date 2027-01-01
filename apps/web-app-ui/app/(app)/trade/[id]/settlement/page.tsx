import type { Metadata } from 'next';
import { DeliveryPage } from '../../../../../src/trade/delivery/page';
import { WithDispute } from '../../../../../src/trade/dispute/DisputeScreen';

/** F-034 (RX-13, RX-14, RX-15). */
export const metadata: Metadata = { title: 'Settlement' };

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return DeliveryPage({
    params,
    render: (id) => <WithDispute id={id} screen="settlement" />,
  });
}
