import type { Metadata } from 'next';
import { DeliveryPage } from '../../../../../../src/trade/delivery/page';
import { RefundReleased } from '../../../../../../src/trade/return/RefundReleased';

/** F-033 (RX-07). */
export const metadata: Metadata = { title: 'Refund' };

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return DeliveryPage({ params, render: (id) => <RefundReleased id={id} /> });
}
