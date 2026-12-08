// @vitest-environment jsdom
// F-069 / F-073 (DX-19, TX-12): the dispatch workspace. The ship form is the phone's (`ship-order.test.tsx`); what is
// tested here is that a tablet and a desktop get the checklist, the order and the route beside the proof fields, and
// that the form still works there.
//
// The phone used to be drawn by its own component below 768px, and these tests guarded that it was. It no longer is:
// `DispatchRoute` renders `ShipOrder` at every width, so the phone opens on the same chooser and carries the same
// handover checklist. The three tests that asserted the old branch now assert what replaced it — a phone seller is
// offered every way to ship, and nothing the wide layout gave is lost on the way down.
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DispatchRoute } from '../src/trade/shipping/DispatchRoute';
import { ShipOrder } from '../src/trade/shipping/ShipOrder';
import { expectNoAxeViolations } from './axe';
import {
  SHELL_RULES,
  answerWith,
  callsTo,
  deliveryDeadline,
  id,
  renderWithApi,
  workspaceTrade,
  type CallFn,
} from './support/workspace';
import { setWidth, type Width } from './support/viewport';

const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
beforeEach(() => {
  api.call.mockReset();
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response('{}', { status: 200 }))),
  );
});

const OPTIONS = {
  tradeId: id(1),
  tradeCode: 'KMT-9042800-NG',
  options: [
    {
      kind: 'PARK',
      label: 'Park Hub Transit',
      available: false,
      reason: { code: 'PARK_NOT_AVAILABLE_IN_CITY', message: "Park isn't available in Ikeja yet" },
    },
    {
      kind: 'SELF_ARRANGED',
      label: 'Arrange my own shipping',
      available: true,
      requiredFields: ['waybillNumber', 'receiptFileId', 'driverPhone', 'vehiclePlate'],
    },
  ],
};

const serve = (trade: unknown, more: Record<string, unknown> = {}) =>
  answerWith(api.call, {
    'GET /trades/:id': trade,
    'GET /trades/:id/ship-options': OPTIONS,
    'GET /trades/:id/delivery-deadline': deliveryDeadline(),
    'POST /files/upload-url': {
      fileId: id(55),
      cloudName: 'komtru',
      uploadUrl: 'https://upload.test/x',
      params: { signature: 's' },
      maxBytes: 5_000_000,
      expiresAt: '2026-11-11T12:00:00.000Z',
    },
    'POST /files/:id/finalize': { fileId: id(55), uploadState: 'PENDING' },
    ...more,
  });

describe.each([['tablet'], ['desktop']] as [Width][])('The dispatch workspace at a %s', (width) => {
  beforeEach(() => setWidth(width));

  it('names the trade and says payment is protected, with the checklist, the order and the route beside the proof', async () => {
    serve(workspaceTrade('FUNDED', 'SELLER'));
    const { container } = renderWithApi(api.call, <ShipOrder id={id(1)} />);
    await chooseOwn();
    expect(screen.getByLabelText('Waybill number')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'Dispatch KMT-9042800-NG' })).toBeTruthy();
    expect(screen.getByText('Payment is protected. Confirm the route and hand the item over.')).toBeTruthy();

    const checklist = screen.getByRole('group', { name: 'Handover checklist' });
    expect(within(checklist).getAllByRole('checkbox')).toHaveLength(2);
    const order = screen.getByRole('complementary', { name: 'Order and route' });
    expect(within(order).getByText('Apple iPhone 13 Pro')).toBeTruthy();
    expect(within(order).getByRole('heading', { name: 'How it travels' })).toBeTruthy();
    expect(within(order).getByText(/You arrange the delivery yourself/)).toBeTruthy();
    // Park is unavailable in this trade's city and a courier company has no screen: no option is drawn.
    expect(screen.queryByText(/Park/)).toBeNull();
    expect(screen.getByRole('link', { name: 'Back to trades' }).getAttribute('href')).toBe('/trades');
    expect(screen.getByRole('link', { name: '‹ Back to the trade' })).toBeTruthy();
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('keeps the checklist a reminder: ticking it opens nothing, and the evidence still does', async () => {
    serve(workspaceTrade('FUNDED', 'SELLER'), {
      'POST /trades/:id/ship/self-arranged': workspaceTrade('SHIPPED', 'SELLER'),
    });
    const { container } = renderWithApi(api.call, <ShipOrder id={id(1)} />);
    await chooseOwn();
    for (const box of within(screen.getByRole('group', { name: 'Handover checklist' })).getAllByRole(
      'checkbox',
    )) {
      fireEvent.click(box);
    }
    const submit = screen.getByRole<HTMLButtonElement>('button', { name: 'Mark as dispatched' });
    expect(submit.disabled).toBe(true);

    fireEvent.change(screen.getByLabelText('Waybill number'), { target: { value: 'KT-883192' } });
    fireEvent.change(screen.getByLabelText('Driver or rider phone'), { target: { value: '08012345678' } });
    fireEvent.change(screen.getByLabelText('Vehicle registration plate'), {
      target: { value: 'lsr 123 ab' },
    });
    fireEvent.change(container.querySelector<HTMLInputElement>('input[type="file"]') as HTMLInputElement, {
      target: { files: [new File(['x'], 'receipt.jpg', { type: 'image/jpeg' })] },
    });
    await waitFor(() => expect(submit.disabled).toBe(false));
    fireEvent.click(submit);
    expect(await screen.findByRole('heading', { name: 'Marked as shipped' })).toBeTruthy();
    expect(callsTo(api.call, 'POST', '/trades/:id/ship/self-arranged')[0]?.body).toEqual({
      waybillNumber: 'KT-883192',
      receiptFileId: id(55),
      driverPhone: '08012345678',
      vehiclePlate: 'LSR 123 AB',
    });
  });

  it('still says dispatch is locked until the payment is protected', async () => {
    serve(workspaceTrade('PENDING_PAYMENT', 'SELLER'));
    renderWithApi(api.call, <ShipOrder id={id(1)} />);
    expect(await screen.findByText(/Dispatch Locked/)).toBeTruthy();
    expect(screen.queryByLabelText('Waybill number')).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Dispatch locked' }).disabled).toBe(true);
  });
});

/**
 * The ship step opens on the chooser since F-066 — every way the platform listed, the refused ones
 * drawn disabled — so reaching the waybill form means making the seller's own choice first. These
 * tests are about the wide layout of that form, not about the choice, so they click through it.
 */
const chooseOwn = async (): Promise<void> => {
  fireEvent.click(await screen.findByLabelText(/Arrange it myself/));
  await screen.findByLabelText('Waybill number');
};

describe('The dispatch workspace, beyond the form', () => {
  beforeEach(() => setWidth('desktop'));

  it('says an item in a dispute was already handed over, and goes on to track it', async () => {
    serve(workspaceTrade('DISPUTED', 'SELLER'));
    renderWithApi(api.call, <DispatchRoute id={id(1)} />);
    expect(await screen.findByText('This item has already been handed over.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Track the delivery' }).getAttribute('href')).toBe(
      `/trade/${id(1)}/track`,
    );
    expect(screen.queryByLabelText('Waybill number')).toBeNull();
  });

  it('offers the step-by-step handover from the workspace, and keeps the way back to the trade', async () => {
    serve(workspaceTrade('FUNDED', 'SELLER'));
    renderWithApi(api.call, <ShipOrder id={id(1)} />);
    await chooseOwn();
    expect(screen.getByRole('link', { name: 'Hand over step by step' }).getAttribute('href')).toBe(
      `/trade/${id(1)}/dispatch/waybill`,
    );
    expect(screen.getByRole('link', { name: '‹ Back to the trade' }).getAttribute('href')).toBe(
      `/trade/${id(1)}`,
    );
  });

  it('keeps the checklist ticks and what was typed when the window is resized across a breakpoint', async () => {
    setWidth('tablet');
    serve(workspaceTrade('FUNDED', 'SELLER'));
    renderWithApi(api.call, <ShipOrder id={id(1)} />);
    await chooseOwn();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Package sealed and labelled' }));
    fireEvent.change(screen.getByLabelText('Waybill number'), { target: { value: 'KT-883192' } });

    // The phone draws the checklist too now, so the tick has somewhere to survive to: it used to be
    // asserted away here, which only proved the layout had swapped, not that the state had held.
    setWidth('phone');
    expect(
      screen.getByRole<HTMLInputElement>('checkbox', { name: 'Package sealed and labelled' }).checked,
    ).toBe(true);
    expect(screen.getByLabelText<HTMLInputElement>('Waybill number').value).toBe('KT-883192');

    setWidth('desktop');
    expect(
      screen.getByRole<HTMLInputElement>('checkbox', { name: 'Package sealed and labelled' }).checked,
    ).toBe(true);
    expect(screen.getByLabelText<HTMLInputElement>('Waybill number').value).toBe('KT-883192');
  });
});

describe('The dispatch workspace on a phone', () => {
  it('is the phone’s ship form, and carries the handover checklist the wide layout has', async () => {
    setWidth('phone');
    serve(workspaceTrade('FUNDED', 'SELLER'));
    renderWithApi(api.call, <ShipOrder id={id(1)} />);
    await chooseOwn();
    expect(screen.getByLabelText('Waybill number')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'Ship KMT-9042800-NG' })).toBeTruthy();
    expect(
      within(screen.getByRole('group', { name: 'Handover checklist' })).getAllByRole('checkbox'),
    ).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Mark as shipped' })).toBeTruthy();
  });

  // X2 "Hand Over" is a mobile web screen in the reference, and the deleted dispatch step was how the
  // phone reached it. Losing it here would have been the same defect as the one dropping the branch fixed.
  it('still reaches the step-by-step handover', async () => {
    setWidth('phone');
    serve(workspaceTrade('FUNDED', 'SELLER'));
    renderWithApi(api.call, <ShipOrder id={id(1)} />);
    await chooseOwn();
    expect(screen.getByRole('link', { name: 'Hand over step by step' }).getAttribute('href')).toBe(
      `/trade/${id(1)}/dispatch/waybill`,
    );
  });
});

describe('The dispatch route', () => {
  it('opens the workspace on a tablet, so Orders’ Dispatch lands on it', async () => {
    setWidth('tablet');
    serve(workspaceTrade('FUNDED', 'SELLER'));
    renderWithApi(api.call, <DispatchRoute id={id(1)} />);
    await chooseOwn();
    expect(screen.getByLabelText('Waybill number')).toBeTruthy();
  });

  /*
   * The defect this file used to guard the wrong way round. `shipHref` lands every seller here, and below
   * 768px this route drew a step hard-coded to "Delivery: Arranged by you" — so a phone seller was never
   * offered the Park hub (F-062) or a logistics company (F-066), both of which had shipped. The route now
   * draws the chooser at every width, and that is what this asserts: the choice is made before the form.
   */
  it('offers a phone seller the choice, before any form', async () => {
    setWidth('phone');
    serve(workspaceTrade('FUNDED', 'SELLER'));
    renderWithApi(api.call, <DispatchRoute id={id(1)} />);
    expect(await screen.findByRole('heading', { name: 'How will you send it?' })).toBeTruthy();
    // Every way the platform listed, the refused one drawn with its reason rather than hidden.
    const park = screen.getByLabelText<HTMLInputElement>(/Through a Park hub/);
    expect(park.disabled).toBe(true);
    expect(screen.getByText(/Park isn't available in Ikeja yet/)).toBeTruthy();
    expect(screen.queryByLabelText('Waybill number')).toBeNull();

    await chooseOwn();
    expect(screen.getByLabelText('Waybill number')).toBeTruthy();
  });
});
