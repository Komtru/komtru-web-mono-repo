// @vitest-environment jsdom
// U4 and U5 (T-173): the one screen that actually releases a parcel.
//
// Every assertion here is about the screen telling the truth: it says "Handed over" only when the server has
// said RELEASED, it counts nothing itself (the remaining attempts are the 422's own extension member), and an
// unsent release never reads as done. No money anywhere (C23) — the cash handling fee is a reminder with no
// amount, because no contract this app reads carries one.
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HandoverScreen } from '../src/screens/HandoverScreen';
import { expectNoAxeViolations } from './axe';
import {
  HUB_A,
  HUB_B,
  ME,
  assignment,
  json,
  navigation,
  on,
  parcel,
  platform,
  problem,
  renderFrame,
  replace,
} from './harness';

let client: ReturnType<typeof platform>['client'];
vi.mock('@komtru/app-kit/react', () => ({ useApiClient: () => client }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push: vi.fn() }),
  useParams: () => navigation.params,
  useSearchParams: () => navigation.search,
}));

const WAITING = parcel('AT_DESTINATION_HUB', { tradeCode: 'KMT-88213' });
const pin = { issued: true, verified: false, locked: false, attemptsRemaining: 3 };
const detail = (p: ReturnType<typeof parcel>, pickup: Partial<typeof pin> = {}) => ({
  ...p,
  hub: assignment(HUB_A, 'Jibowu Park Hub', 'H-JIB-004').hub,
  pins: { DROPOFF: { ...pin, verified: true }, PICKUP: { ...pin, ...pickup } },
});

const parcelRoutes = (p: ReturnType<typeof parcel>, pickup: Partial<typeof pin> = {}) => [
  on('GET', new RegExp(`/park/agent/parcels/${p.id}$`), () => json(detail(p, pickup))),
  on('GET', '/park/agent/parcels', () => json({ items: [p], page: 1, limit: 100, total: 1 })),
];

const released = (p: ReturnType<typeof parcel>) =>
  on('POST', /\/release$/, () =>
    json({ parcelId: p.id, status: 'RELEASED', hubId: HUB_A, replayed: false, caseId: null }),
  );

const wrongPin = (attemptsRemaining: number) =>
  on('POST', /\/release$/, () =>
    problem(422, 'PARK_PIN_INVALID', 'That PIN is not right', {
      detail: 'Ask for the 4-digit PIN from their trade and try again.',
      attemptsRemaining,
    }),
  );

const typePin = async (value: string) => {
  const field = await screen.findByLabelText('Ask the buyer for their pickup PIN');
  fireEvent.change(field, { target: { value } });
};

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response('{}', { status: 200 }))),
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('safe handover (U4)', () => {
  it('sends the PIN under one key and draws the release from the server answer', async () => {
    const p = platform([...parcelRoutes(WAITING), released(WAITING)]);
    client = p.client;
    const { container } = renderFrame(client, <HandoverScreen id={WAITING.id} />, { title: 'Handover' });

    expect(await screen.findByText(/Never release a parcel without this PIN matching/)).toBeTruthy();
    await expectNoAxeViolations(container);
    await typePin('4471');
    fireEvent.click(screen.getByRole('button', { name: 'Validate & release parcel' }));

    expect(await screen.findByText('Handed over')).toBeTruthy();
    const write = p.writes.find((w) => w.path.endsWith('/release'));
    expect(write?.path).toContain(WAITING.id);
    expect(write?.body).toEqual({ pin: '4471' });
    expect(write?.key).toBeTruthy();
  });

  it('reminds the agent to take the cash handling fee, recording nothing and naming no amount', async () => {
    const p = platform([...parcelRoutes(WAITING), released(WAITING)]);
    client = p.client;
    const { container } = renderFrame(client, <HandoverScreen id={WAITING.id} />);
    await typePin('4471');
    fireEvent.click(await screen.findByRole('button', { name: 'Validate & release parcel' }));

    expect(await screen.findByText('Collect the cash handling fee now')).toBeTruthy();
    expect(screen.getByText(/Komtru records nothing about it/)).toBeTruthy();
    // C23: no money on any park-agent screen. No naira sign, no amount, no fee field in the write.
    expect(container.textContent).not.toContain('₦');
    expect(container.textContent).not.toMatch(/\d[\d,.]*\s*(naira|NGN)/i);
    expect(JSON.stringify(p.writes)).not.toMatch(/fee|amount|minor|price|payout/i);
  });

  it('will not send a PIN that is not four digits, and says so', async () => {
    const p = platform(parcelRoutes(WAITING));
    client = p.client;
    renderFrame(client, <HandoverScreen id={WAITING.id} />);
    await typePin('44');
    fireEvent.click(await screen.findByRole('button', { name: 'Validate & release parcel' }));
    expect(await screen.findByText('The PIN is 4 digits')).toBeTruthy();
    expect(p.writes).toHaveLength(0);
  });

  it('shows the release as waiting, not done, while it sits on the phone', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const p = platform([...parcelRoutes(WAITING), released(WAITING)]);
    client = p.client;
    renderFrame(client, <HandoverScreen id={WAITING.id} />);
    await typePin('4471');
    fireEvent.click(await screen.findByRole('button', { name: 'Validate & release parcel' }));

    expect((await screen.findAllByText('Waiting to send')).length).toBeGreaterThan(0);
    expect(screen.queryByText('Handed over')).toBeNull();
    // The PIN has not been checked, so the agent must not type it again: that would spend a second attempt.
    expect(screen.getByText(/use one of the three attempts when it sends/)).toBeTruthy();
    expect(p.writes.some((w) => w.path.endsWith('/release'))).toBe(false);
  });

  it('refuses an agent without can_release, and shows no PIN field', async () => {
    client = platform(parcelRoutes(WAITING), ME, [
      assignment(HUB_A, 'Jibowu Park Hub', 'H-JIB-004', { canRelease: false }),
    ]).client;
    renderFrame(client, <HandoverScreen id={WAITING.id} />);
    expect(await screen.findByText("You can't hand this parcel over")).toBeTruthy();
    expect(screen.queryByLabelText('Ask the buyer for their pickup PIN')).toBeNull();
  });

  it('refuses a parcel that is still travelling to its destination hub', async () => {
    const travelling = parcel('AT_SOURCE_HUB', { originHubId: HUB_A, destinationHubId: HUB_B, hubId: HUB_A });
    client = platform(parcelRoutes(travelling)).client;
    renderFrame(client, <HandoverScreen id={travelling.id} />);
    expect(await screen.findByText("You can't hand this parcel over")).toBeTruthy();
  });

  it('says nothing was released when the parcel will not load', async () => {
    client = platform([
      on('GET', new RegExp(`/park/agent/parcels/${WAITING.id}$`), () =>
        problem(404, 'NOT_FOUND', 'Not found'),
      ),
    ]).client;
    renderFrame(client, <HandoverScreen id={WAITING.id} />);
    expect(await screen.findByText("We couldn't load this parcel")).toBeTruthy();
    expect(screen.getByText(/Nothing has been released/)).toBeTruthy();
  });
});

describe("the PIN doesn't match (U5)", () => {
  it('keeps the parcel held, counts the attempts the server counted, and offers the flag', async () => {
    const p = platform([...parcelRoutes(WAITING), wrongPin(2)]);
    client = p.client;
    const { container } = renderFrame(client, <HandoverScreen id={WAITING.id} />, { title: 'Handover' });
    await typePin('0000');
    fireEvent.click(await screen.findByRole('button', { name: 'Validate & release parcel' }));

    expect(await screen.findByText("PIN doesn't match — parcel stays held")).toBeTruthy();
    expect(
      screen.getByText(/Nothing releases on a wrong PIN. Ask the person to check their Active Trade screen/),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Two more attempts before this gets flagged for TrustOps review — never release on a hunch, even if the person insists they're the buyer.",
      ),
    ).toBeTruthy();
    expect(screen.queryByText('Handed over')).toBeNull();
    expect(screen.getByRole('link', { name: 'Flag this pickup attempt' }).getAttribute('href')).toBe(
      `/incident?parcel=${WAITING.id}&reason=PIN_WRONG`,
    );
    await expectNoAxeViolations(container);
  });

  it('counts the last attempt in the singular, from the server and not from a tally of its own', async () => {
    client = platform([...parcelRoutes(WAITING), wrongPin(1)]).client;
    renderFrame(client, <HandoverScreen id={WAITING.id} />);
    await typePin('0000');
    fireEvent.click(await screen.findByRole('button', { name: 'Validate & release parcel' }));
    expect(
      await screen.findByText(/One more attempt before this gets flagged for TrustOps review/),
    ).toBeTruthy();
  });

  it('clears the field for another try without sending anything', async () => {
    const p = platform([...parcelRoutes(WAITING), wrongPin(2)]);
    client = p.client;
    renderFrame(client, <HandoverScreen id={WAITING.id} />);
    await typePin('0000');
    fireEvent.click(await screen.findByRole('button', { name: 'Validate & release parcel' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));

    expect(screen.queryByText("PIN doesn't match — parcel stays held")).toBeNull();
    const field = screen.getByLabelText<HTMLInputElement>('Ask the buyer for their pickup PIN');
    expect(field.value).toBe('');
    expect(p.writes.filter((w) => w.path.endsWith('/release'))).toHaveLength(1);
  });

  it('freezes the release once the server says the PIN is locked', async () => {
    client = platform([
      ...parcelRoutes(WAITING),
      on('POST', /\/release$/, () =>
        problem(409, 'PARK_PIN_LOCKED', 'This PIN is locked', {
          detail: 'Three attempts have failed, so release is frozen.',
        }),
      ),
    ]).client;
    renderFrame(client, <HandoverScreen id={WAITING.id} />);
    await typePin('0000');
    fireEvent.click(await screen.findByRole('button', { name: 'Validate & release parcel' }));

    expect(await screen.findByText('This PIN is locked')).toBeTruthy();
    expect(screen.queryByLabelText('Ask the buyer for their pickup PIN')).toBeNull();
    expect(screen.getByRole('link', { name: 'Flag this pickup attempt' })).toBeTruthy();
  });

  it('opens locked when the parcel itself arrives with a locked pickup PIN', async () => {
    const p = platform(parcelRoutes(WAITING, { locked: true, attemptsRemaining: 0 }));
    client = p.client;
    const { container } = renderFrame(client, <HandoverScreen id={WAITING.id} />, { title: 'Handover' });
    expect(await screen.findByText('This PIN is locked')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Validate & release parcel' })).toBeNull();
    expect(p.writes).toHaveLength(0);
    await expectNoAxeViolations(container);
  });
});
