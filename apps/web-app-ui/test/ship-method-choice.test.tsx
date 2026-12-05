// @vitest-environment jsdom
// F-066: the seller's choice of how to ship, drawn from the platform's own list.
//
// The rule this file exists to hold: EVERY option the platform returns is drawn, including the
// ones it says are not available. Before this, the screen rendered the chooser only when Park was
// available and dropped company rows entirely, so a seller whose city has no hub was shown the
// self-arranged form with no sign that Park or a courier existed at all.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ShipMethodChoice } from '../src/trade/shipping/ShipMethodChoice';

afterEach(cleanup);

const PARK_OFF = {
  kind: 'PARK' as const,
  label: 'Park Hub Transit',
  available: false,
  reason: { code: 'PARK_NOT_AVAILABLE_IN_CITY', message: "Park isn't available in Awka or Jos yet" },
};
const PARK_ON = { kind: 'PARK' as const, label: 'Park Hub Transit', available: true, reason: null };
const GIG = { kind: 'COMPANY' as const, companyId: 'c-gig', name: 'GIG Logistics', available: true };
const OWN = {
  kind: 'SELF_ARRANGED' as const,
  label: 'Arrange my own shipping',
  available: true,
  requiredFields: ['waybillNumber'],
};

const show = (options: unknown[], onChoose = vi.fn()) => {
  const result = render(
    <ShipMethodChoice options={options as never} chosen={undefined} onChoose={onChoose} />,
  );
  return { ...result, onChoose };
};

const radio = (name: string | RegExp) => screen.getByRole<HTMLInputElement>('radio', { name });

describe('every option is shown, available or not', () => {
  it('draws Park disabled with the platform’s own reason, and never hides it', () => {
    show([PARK_OFF, GIG, OWN]);
    const park = radio(/Park hub/i);
    expect(park.disabled).toBe(true);
    // The reason is text on the page, not a title attribute: a touch device has no hover, and the
    // people most likely to meet an unserved city are on phones.
    expect(screen.getByText("Park isn't available in Awka or Jos yet")).toBeTruthy();
    expect(radio(/GIG Logistics/).disabled).toBe(false);
    expect(radio(/Arrange it myself/).disabled).toBe(false);
  });

  it('shows the chooser even when only one way is actually available', () => {
    show([PARK_OFF, OWN]);
    expect(radio(/Park hub/i).disabled).toBe(true);
    expect(radio(/Arrange it myself/).disabled).toBe(false);
  });

  it('cannot be chosen when it is disabled: clicking Park reports nothing', () => {
    const { onChoose } = show([PARK_OFF, OWN]);
    fireEvent.click(radio(/Park hub/i));
    expect(onChoose).not.toHaveBeenCalled();
  });
});

describe('what a choice reports', () => {
  it('reports Park when Park is available', () => {
    const { onChoose } = show([PARK_ON, GIG, OWN]);
    fireEvent.click(radio(/Park hub/i));
    expect(onChoose).toHaveBeenCalledWith({ kind: 'PARK' });
  });

  it('reports the company by id, so the caller never has to match on a name', () => {
    const { onChoose } = show([PARK_OFF, GIG, OWN]);
    fireEvent.click(radio(/GIG Logistics/));
    expect(onChoose).toHaveBeenCalledWith({ kind: 'COMPANY', companyId: 'c-gig', name: 'GIG Logistics' });
  });

  it('reports the seller’s own arrangement', () => {
    const { onChoose } = show([PARK_OFF, OWN]);
    fireEvent.click(radio(/Arrange it myself/));
    expect(onChoose).toHaveBeenCalledWith({ kind: 'SELF_ARRANGED' });
  });

  it('lists every company the platform sent, each its own row', () => {
    const second = { kind: 'COMPANY' as const, companyId: 'c-kwik', name: 'Kwik Delivery', available: true };
    show([PARK_OFF, GIG, second, OWN]);
    expect(screen.getAllByRole('radio')).toHaveLength(4);
    expect(radio(/Kwik Delivery/)).toBeTruthy();
  });

  it('disables a company the platform marked unavailable and still draws it', () => {
    show([PARK_OFF, { ...GIG, available: false }, OWN]);
    expect(radio(/GIG Logistics/).disabled).toBe(true);
  });
});
