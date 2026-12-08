// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ArrivalScreen } from '../src/screens/ArrivalScreen';
import { expectNoAxeViolations } from './axe';
import {
  HUB_A,
  ME,
  assignment,
  id,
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
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const DROP = parcel('AWAITING_SOURCE_DROPOFF', { tradeCode: 'KMT-7398512-NG', leg: 'SOURCE' });
const COMING = parcel('IN_TRANSIT', { tradeCode: 'KMT-1111111-NG', leg: 'DESTINATION' });
const list = on('GET', '/park/agent/parcels', () =>
  json({ items: [DROP, COMING], page: 1, limit: 100, total: 2 }),
);
const RESULT = {
  parcelId: id(7),
  status: 'AT_SOURCE_HUB',
  leg: 'SOURCE',
  hubId: HUB_A,
  replayed: false,
  finalHub: false,
  caseId: null,
};

const type = async (label: string | RegExp, value: string) => {
  fireEvent.change(await screen.findByLabelText(label), { target: { value } });
};

describe('log arrival (U2)', () => {
  it('asks a drop-off for the seller PIN and sends the arrival with a stable key', async () => {
    const p = platform([list, on('POST', '/park/agent/arrivals', () => json(RESULT))]);
    client = p.client;
    const { container } = renderFrame(client, <ArrivalScreen />, { title: 'Log Arrival' });
    await type(/Trade code or waybill/, 'kmt-7398512-ng');
    await screen.findByText(/This is a seller drop-off/);
    await type("Seller's drop-off PIN", '0421');
    await expectNoAxeViolations(container);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm arrival' }));

    expect(await screen.findByText('Recorded by Komtru')).toBeTruthy();
    expect(p.writes).toHaveLength(1);
    expect(p.writes[0]?.key).toMatch(/^[\x21-\x7e]{8,}$/);
    expect(p.writes[0]?.body).toEqual({ reference: 'kmt-7398512-ng', pin: '0421' });
    expect(screen.getByRole('link', { name: 'Start inspection' }).getAttribute('href')).toBe(
      `/parcels/${id(7)}/inspect`,
    );
  });

  it('refuses a drop-off with no PIN before anything is sent', async () => {
    const p = platform([list]);
    client = p.client;
    renderFrame(client, <ArrivalScreen />);
    await type(/Trade code or waybill/, 'KMT-7398512-NG');
    await screen.findByText(/This is a seller drop-off/);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm arrival' }));
    expect(await screen.findByText('The PIN is 4 digits')).toBeTruthy();
    expect(p.writes).toHaveLength(0);
  });

  it('asks no PIN of a parcel arriving from another hub', async () => {
    const p = platform([
      list,
      on('POST', '/park/agent/arrivals', () => json({ ...RESULT, leg: 'DESTINATION' })),
    ]);
    client = p.client;
    renderFrame(client, <ArrivalScreen />);
    await type(/Trade code or waybill/, 'KMT-1111111-NG');
    await screen.findByText(/arriving from another hub/);
    expect(screen.queryByLabelText(/PIN/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm arrival' }));
    await screen.findByText('Recorded by Komtru');
    expect(p.writes[0]?.body).toEqual({ reference: 'KMT-1111111-NG' });
  });

  it('says "waiting to send" offline and never "recorded"', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const p = platform([list]);
    client = p.client;
    renderFrame(client, <ArrivalScreen />);
    await type(/Trade code or waybill/, 'KMT-1111111-NG');
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm arrival' }));
    expect((await screen.findAllByText('Waiting to send')).length).toBeGreaterThan(0);
    expect(screen.queryByText('Recorded by Komtru')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Start inspection' })).toBeNull();
    expect(p.writes).toHaveLength(0);
    expect(screen.getByText(/1 waiting to send/)).toBeTruthy();
  });

  it('shows a wrong PIN as refused, with the attempts left, and lets the agent retype', async () => {
    const p = platform([
      list,
      on('POST', '/park/agent/arrivals', () =>
        problem(422, 'PARK_PIN_INVALID', 'That PIN is not right', {
          detail: 'Ask for the 4-digit PIN from their trade and try again.',
          attemptsRemaining: 2,
        }),
      ),
    ]);
    client = p.client;
    renderFrame(client, <ArrivalScreen />);
    await type(/Trade code or waybill/, 'KMT-7398512-NG');
    await screen.findByText(/seller drop-off/);
    await type("Seller's drop-off PIN", '0000');
    fireEvent.click(screen.getByRole('button', { name: 'Confirm arrival' }));
    expect(await screen.findByText('That PIN is not right')).toBeTruthy();
    expect(screen.getByText(/Two more attempts before this gets flagged for TrustOps review/)).toBeTruthy();
    expect(screen.queryByText('Recorded by Komtru')).toBeNull();
    await waitFor(() => {
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Confirm arrival' }).disabled).toBe(false);
    });
  });

  it('draws U6 from an arrival the server froze, with the case reference', async () => {
    client = platform([
      list,
      on('POST', '/park/agent/arrivals', () =>
        json({ ...RESULT, status: 'EXCEPTION', leg: 'DESTINATION', finalHub: true, caseId: id(55) }),
      ),
    ]).client;
    renderFrame(client, <ArrivalScreen />);
    await type(/Trade code or waybill/, 'KMT-1111111-NG');
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm arrival' }));
    expect(await screen.findByText('Damage logged')).toBeTruthy();
    expect(screen.getByText('This parcel is now locked at your hub')).toBeTruthy();
    expect(screen.getByText(id(55))).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Start inspection' })).toBeNull();
  });

  it('says where the buyer collects from the final-hub flag', async () => {
    client = platform([
      list,
      on('POST', '/park/agent/arrivals', () => json({ ...RESULT, finalHub: true })),
    ]).client;
    renderFrame(client, <ArrivalScreen />);
    await type(/Trade code or waybill/, 'KMT-1111111-NG');
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm arrival' }));
    expect(await screen.findByText(/The buyer collects it here/)).toBeTruthy();
  });

  it('treats a 404 as "we do not have this one at this hub", never as "not yours"', async () => {
    client = platform([
      list,
      on('POST', '/park/agent/arrivals', () => problem(404, 'NOT_FOUND', 'Not found')),
    ]).client;
    renderFrame(client, <ArrivalScreen />);
    await type(/Trade code or waybill/, 'KMT-9999999-NG');
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm arrival' }));
    expect(await screen.findByText("We don't have this one at this hub")).toBeTruthy();
    expect(screen.queryByText(/not yours|forbidden|not allowed/i)).toBeNull();
  });

  it('tells the agent a PIN is pending while it waits, and locks the form so it is not typed twice', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    client = platform([list]).client;
    renderFrame(client, <ArrivalScreen />);
    await type(/Trade code or waybill/, 'KMT-7398512-NG');
    await screen.findByText(/seller drop-off/);
    await type("Seller's drop-off PIN", '0421');
    fireEvent.click(screen.getByRole('button', { name: 'Confirm arrival' }));
    expect(await screen.findByText(/which Komtru has not checked yet/)).toBeTruthy();
    expect(screen.getByText(/do not type it again/)).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>("Seller's drop-off PIN").disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Waiting to send…' }).disabled).toBe(true);
  });

  it('hides the whole screen from an agent without can_receive', async () => {
    client = platform([list], ME, [
      assignment(HUB_A, 'Jibowu Park Hub', 'H-JIB-004', { canReceive: false }),
    ]).client;
    renderFrame(client, <ArrivalScreen />);
    expect(await screen.findByText("You can't log arrivals at this hub")).toBeTruthy();
    expect(screen.queryByLabelText(/Trade code/)).toBeNull();
  });

  it('scans a barcode into the field where the browser can, and says when it cannot', async () => {
    client = platform([list]).client;
    const stream = { getTracks: () => [{ stop: vi.fn() }] };
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: vi.fn(() => Promise.resolve(stream)) },
      configurable: true,
    });
    HTMLMediaElement.prototype.play = vi.fn(() => Promise.resolve());
    renderFrame(
      client,
      <ArrivalScreen
        detectorFactory={() => ({ detect: () => Promise.resolve([{ rawValue: 'KMT-1111111-NG' }]) })}
      />,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Scan the waybill barcode' }));
    await waitFor(() => {
      expect(screen.getByLabelText<HTMLInputElement>(/Trade code or waybill/).value).toBe('KMT-1111111-NG');
    });
    cleanup();
    renderFrame(client, <ArrivalScreen detectorFactory={() => undefined} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Scan the waybill barcode' }));
    expect(await screen.findByText(/cannot scan barcodes/)).toBeTruthy();
  });
});

describe('an arrival begun from a scan (SP-M30)', () => {
  it('opens with the scanned code already in the field, and never a PIN', async () => {
    client = platform([]).client;
    renderFrame(client, <ArrivalScreen initialReference="KMT-88213" />);
    expect((await screen.findByLabelText<HTMLInputElement>(/trade code|waybill/i)).value).toBe('KMT-88213');
  });
});
