import type { Metadata } from 'next';
import { DeliveryPage } from '../../../../../src/trade/delivery/page';
import { LeaveReview } from '../../../../../src/trade/review/LeaveReview';

/** F-038 (AC5, SR1). A static route, so it takes precedence over `/trade/[id]/[tab]`. */
export const metadata: Metadata = { title: 'Leave a Review' };

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return DeliveryPage({ params, render: (id) => <LeaveReview id={id} /> });
}
