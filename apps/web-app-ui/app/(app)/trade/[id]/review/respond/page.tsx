import type { Metadata } from 'next';
import { DeliveryPage } from '../../../../../../src/trade/delivery/page';
import { RespondToReview } from '../../../../../../src/trade/review/RespondToReview';

/** F-038 (SR2): the one public response to a review received on this trade. */
export const metadata: Metadata = { title: 'Respond to Review' };

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return DeliveryPage({ params, render: (id) => <RespondToReview id={id} /> });
}
