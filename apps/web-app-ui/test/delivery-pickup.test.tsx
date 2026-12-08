// @vitest-environment jsdom
// F-028 / CWT-S11, and AB2 for a trade going through Park (F-062). Which one the screen draws is the platform's
// answer: a trade with a Park parcel has a handover read, and a trade without one answers 404.
import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Pickup } from '../src/trade/delivery/Pickup';
import { expectNoAxeViolations } from './axe';
import { atWidth, unwidth } from './support/viewport';
import {
  SHELL_RULES,
  answerWith,
  id,
  inspectionRead,
  renderWithApi,
  workspaceTrade,
  type CallFn,
} from './support/workspace';

const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));
afterEach(() => {
  cleanup();
  unwidth();
});
beforeEach(() => {
  api.call.mockReset();
});

const serve = (trade: unknown, more: Record<string, unknown> = {}) => {
  answerWith(api.call, { 'GET /trades/:id': trade, 'GET /trades/:id/inspection': inspectionRead(), ...more });
  return renderWithApi(api.call, <Pickup id={id(1)} />);
};

describe('CWT-S11 delivery details (self-arranged)', () => {
  it('tells the buyer who is delivering where, with no PIN and no hub', async () => {
    const { container } = serve(workspaceTrade('SHIPPED', 'BUYER'));
    expect(await screen.findByText('Waybill KT-883192')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'Delivery Details' })).toBeTruthy();
    expect(screen.getByText(/There is no release PIN/)).toBeTruthy();
    expect(screen.getByText('Delivery to you')).toBeTruthy();
    expect(screen.queryByText(/Park Hub|Release PIN|482/)).toBeNull();
    expect(screen.getByText(/48 hours of inspection time starts when you confirm/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to trade' }).getAttribute('href')).toBe(`/trade/${id(1)}`);
    expect(screen.getByRole('link', { name: 'Track the delivery' }).getAttribute('href')).toBe(
      `/trade/${id(1)}/track`,
    );
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('words it for the seller, and says nothing is handed over before dispatch', async () => {
    serve(workspaceTrade('FUNDED', 'SELLER'));
    expect(await screen.findByText(/You are arranging this delivery/)).toBeTruthy();
    expect(screen.getByText('Not handed over yet')).toBeTruthy();
    expect(screen.getByText('Delivery to the buyer')).toBeTruthy();
  });

  it('has nothing to show before payment or after receipt', async () => {
    serve(workspaceTrade('PENDING_PAYMENT', 'BUYER'));
    expect(await screen.findByText(/no delivery details to show/)).toBeTruthy();
    cleanup();
    serve(workspaceTrade('INSPECTION', 'BUYER'));
    expect(await screen.findByText(/This item has been received/)).toBeTruthy();
  });

  it('says the shipment could not be loaded, and an error or offline read of the trade', async () => {
    serve(workspaceTrade('SHIPPED', 'BUYER'), { 'GET /trades/:id/inspection': new Error('boom') });
    expect(await screen.findByText(/We couldn’t load the shipment details/)).toBeTruthy();
    cleanup();
    const online = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    serve(workspaceTrade('SHIPPED', 'BUYER'), { 'GET /trades/:id/inspection': new Error('boom') });
    expect(await screen.findByText(/You’re offline, so we can’t load the shipment details/)).toBeTruthy();
    online.mockRestore();
    cleanup();
    answerWith(api.call, { 'GET /trades/:id': new Error('down') });
    renderWithApi(api.call, <Pickup id={id(1)} />);
    expect(screen.getByRole('status')).toBeTruthy();
    expect(await screen.findByText('Couldn’t load this trade')).toBeTruthy();
  });
});

// --- AB2: the buyer's pickup PIN (F-062) --------------------------------------------------------

const HUB = {
  id: id(60),
  code: 'H-JIB-004',
  name: 'Jibowu Park Hub',
  branch: 'Jibowu',
  cityId: id(71),
  addressLine: '12 Ikorodu Road, Jibowu',
  landmark: 'Beside the bus terminal',
  operatingHours: 'Mon to Sat, 7am to 7pm',
};

const handover = (over: Record<string, unknown> = {}) => ({
  tradeId: id(1),
  parcelId: id(61),
  status: 'AT_DESTINATION_HUB',
  yourRole: 'BUYER',
  leg: 'PICKUP',
  pin: '7392',
  pinLocked: false,
  pinVerified: false,
  attemptsRemaining: 3,
  dropoffHub: HUB,
  collectionHub: HUB,
  sameHub: true,
  ...over,
});

describe('AB2: collecting from a Park hub', () => {
  it('shows the buyer their own PIN, the hub to go to, and no money', async () => {
    const { container } = serve(workspaceTrade('SHIPPED', 'BUYER'), {
      'GET /trades/:id/park-handover': handover(),
    });
    expect(await screen.findByText('7392')).toBeTruthy();
    expect(screen.getByText('Your pickup PIN')).toBeTruthy();
    expect(screen.getByText(/it is the only thing that unlocks your parcel/)).toBeTruthy();
    expect(screen.getByText('12 Ikorodu Road, Jibowu · Beside the bus terminal')).toBeTruthy();
    expect(screen.getByText('Mon to Sat, 7am to 7pm')).toBeTruthy();
    expect(screen.getByText('At the collection hub, ready for you')).toBeTruthy();
    expect(screen.getByText(/Only share this in person, at the hub/)).toBeTruthy();
    expect(screen.getByText(/inspection time starts when the agent hands the parcel over/)).toBeTruthy();
    // C23: no amount, no fee, anywhere on the buyer's pickup screen.
    expect(container.textContent).not.toContain('₦');
    expect(container.textContent).not.toMatch(/fee/i);
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('gives the seller their drop-off leg on the same trade, never the buyer’s', async () => {
    serve(workspaceTrade('FUNDED', 'SELLER'), {
      'GET /trades/:id/park-handover': handover({
        yourRole: 'SELLER',
        leg: 'DROPOFF',
        pin: '1188',
        status: 'AWAITING_SOURCE_DROPOFF',
      }),
    });
    expect(await screen.findByText('Your drop-off PIN')).toBeTruthy();
    expect(screen.getByText('1188')).toBeTruthy();
    expect(screen.getByText(/Take the item to Jibowu Park Hub/)).toBeTruthy();
    expect(screen.getByText('Waiting for the seller to drop it at the hub')).toBeTruthy();
    expect(screen.queryByText('7392')).toBeNull();
  });

  it('shows no digits once the PIN has been used, or locked by three wrong attempts', async () => {
    serve(workspaceTrade('SHIPPED', 'BUYER'), {
      'GET /trades/:id/park-handover': handover({ pinVerified: true, status: 'RELEASED' }),
    });
    expect(await screen.findByText('This PIN has been used')).toBeTruthy();
    expect(screen.queryByText('7392')).toBeNull();
    cleanup();
    serve(workspaceTrade('SHIPPED', 'BUYER'), {
      'GET /trades/:id/park-handover': handover({ pin: null, pinLocked: true }),
    });
    expect(await screen.findByText('This PIN is locked')).toBeTruthy();
    expect(screen.getByText(/Nothing has been released/)).toBeTruthy();
  });

  it('falls back to the self-arranged details when the trade has no Park parcel', async () => {
    serve(workspaceTrade('SHIPPED', 'BUYER'), {
      'GET /trades/:id/park-handover': new Error('404'),
    });
    expect(await screen.findByText(/There is no release PIN/)).toBeTruthy();
    expect(screen.queryByText('Your pickup PIN')).toBeNull();
  });
});

describe('DX-22: the PIN and the place beside where the parcel is and what to check', () => {
  const park = () =>
    serve(workspaceTrade('SHIPPED', 'BUYER'), { 'GET /trades/:id/park-handover': handover() });

  it('draws “Before you collect” and the parcel’s state in a second column from a tablet up, and not on a phone', async () => {
    atWidth('desktop');
    park();
    await screen.findByText('7392');
    const rail = screen.getByRole('region', { name: 'Where the parcel is and what to check' });
    expect(within(rail).getByRole('heading', { name: 'Before you collect' })).toBeTruthy();
    expect(within(rail).getByText('At the collection hub, ready for you')).toBeTruthy();
    expect(
      within(rail).getByText(/inspection time starts when the agent hands the parcel over/),
    ).toBeTruthy();
    // The PIN and the hub stay in the main column, not the rail.
    expect(within(rail).queryByText('7392')).toBeNull();
    cleanup();
    atWidth('mobile');
    park();
    await screen.findByText('7392');
    expect(screen.queryByRole('heading', { name: 'Before you collect' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Where the parcel is and what to check' })).toBeNull();
    // The phone still says where the parcel is, in its own order.
    expect(screen.getByText('At the collection hub, ready for you')).toBeTruthy();
  });

  it('does not draw the reference’s “12 hours after arrival” clock, which is not the platform’s rule', async () => {
    atWidth('desktop');
    park();
    await screen.findByText('7392');
    expect(screen.queryByText(/12 hours after arrival/)).toBeNull();
    expect(screen.queryByText(/starts automatically/)).toBeNull();
  });

  it('gives the seller’s drop-off leg no collection checks', async () => {
    atWidth('desktop');
    serve(workspaceTrade('FUNDED', 'SELLER'), {
      'GET /trades/:id/park-handover': handover({
        yourRole: 'SELLER',
        leg: 'DROPOFF',
        pin: '1188',
        status: 'AWAITING_SOURCE_DROPOFF',
      }),
    });
    await screen.findByText('1188');
    expect(screen.queryByRole('heading', { name: 'Before you collect' })).toBeNull();
  });
});
