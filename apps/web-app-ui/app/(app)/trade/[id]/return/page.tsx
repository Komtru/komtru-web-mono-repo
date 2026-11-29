import type { Metadata } from 'next';
import { DeliveryPage } from '../../../../../src/trade/delivery/page';
import { ReturnScreen } from '../../../../../src/trade/return/ReturnScreen';

/** F-033 (RX-02 for the buyer, RX-05 for the seller). */
export const metadata: Metadata = { title: 'Return' };

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return DeliveryPage({ params, render: (id) => <ReturnScreen id={id} /> });
}
