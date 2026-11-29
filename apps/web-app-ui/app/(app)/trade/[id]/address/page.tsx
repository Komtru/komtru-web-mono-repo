import type { Metadata } from 'next';
import { ChangeAddress } from '../../../../../src/trade/lifecycle/ChangeAddress';
import { DeliveryPage } from '../../../../../src/trade/delivery/page';

export const metadata: Metadata = { title: 'Delivery address' };

/** F-031 (SP-M22). A static route, so it takes precedence over `/trade/[id]/[tab]`. */
export default function Page({ params }: { params: Promise<{ id: string }> }): Promise<React.JSX.Element> {
  return DeliveryPage({ params, render: (id) => <ChangeAddress id={id} /> });
}
