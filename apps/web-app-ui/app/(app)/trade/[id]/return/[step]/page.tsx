import type { Metadata } from 'next';
import { DeliveryPage } from '../../../../../../src/trade/delivery/page';
import { ReturnNotTracked } from '../../../../../../src/trade/return/ReturnNotTracked';

/** F-033 (RX-03, RX-04, RX-06, RX-08, RX-09, RX-18, RX-19): the tracked-return steps the platform does not run yet. */
export const metadata: Metadata = { title: 'Return' };

export default async function Page({ params }: { params: Promise<{ id: string; step: string }> }) {
  const { step } = await params;
  return DeliveryPage({ params, render: (id) => <ReturnNotTracked id={id} step={step} /> });
}
