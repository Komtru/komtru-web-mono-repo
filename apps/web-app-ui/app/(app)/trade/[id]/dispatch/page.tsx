import type { Metadata } from 'next';
import { DispatchRoute } from '../../../../../src/trade/shipping/DispatchRoute';
import { DeliveryPage } from '../../../../../src/trade/delivery/page';

export const metadata: Metadata = { title: 'Ship Order' };

/**
 * The ship screen at every width: Seller-3/X1/X2 on a phone, and DX-19/TX-12 — the same screen arranged for
 * the window — from a tablet up (F-069, F-073). It drew CWT-S08 on a phone until 2026-12-08; see `DispatchRoute`
 * for why that one branch hid Park and the logistics companies from every seller who was not on a laptop.
 */
export default function Page({ params }: { params: Promise<{ id: string }> }): Promise<React.JSX.Element> {
  return DeliveryPage({ params, render: (id) => <DispatchRoute id={id} /> });
}
