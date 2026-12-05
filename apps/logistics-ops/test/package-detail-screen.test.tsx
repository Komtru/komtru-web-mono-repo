// @vitest-environment jsdom
// T-162's detail: the whole pipeline, the one step this package may take next, the tracking number
// `SHIPPED` cannot go without, and what an out-of-order move is told.
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PackageDetailScreen } from '../src/packages/PackageDetailScreen';
import { expectNoAxeViolations } from './axe';
import {
  ME,
  answer,
  callsTo,
  detail,
  disabled,
  pkg,
  problem,
  renderWithQuery,
  setOnline,
  type CallFn,
} from './support/packages';

const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));
vi.mock('@komtru/app-kit/react', () => ({ useApiClient: () => api }));
vi.mock('@komtru/api-client/react', () => ({ useSocket: () => ({ socket: null, connected: false }) }));

const ONE = '/logistics/packages/:id';
const ADVANCE = '/logistics/packages/:id/advance';
const DELIVER = '/logistics/packages/:id/deliver';

const ACCEPTED_AT = '2026-11-18T09:05:00.000Z';
const PICKED_UP_AT = '2026-11-18T11:20:00.000Z';
const PACKAGED_AT = '2026-11-18T12:40:00.000Z';

const accepted = pkg(1, { status: 'ACCEPTED', acceptedAt: ACCEPTED_AT });
const packaged = pkg(1, {
  status: 'PACKAGED',
  acceptedAt: ACCEPTED_AT,
  pickedUpAt: PICKED_UP_AT,
  packagedAt: PACKAGED_AT,
});
const ID = accepted.id;

const serve = (item: Parameters<typeof detail>[0], extra: Record<string, unknown> = {}) =>
  answer(api.call, { [`GET ${ONE}`]: detail(item), ...extra });

const show = (me = ME) => renderWithQuery(<PackageDetailScreen me={me} id={ID} />);

beforeEach(() => {
  api.call.mockReset();
});
afterEach(() => {
  cleanup();
  setOnline(true);
});

describe('PackageDetailScreen', () => {
  it('names the wait rather than spinning', () => {
    answer(api.call, { [`GET ${ONE}`]: () => new Promise(() => undefined) });
    show();
    expect(screen.getByRole('status').textContent).toMatch(/loading/i);
  });

  it('draws the whole pipeline, marks where the package stands, and stamps what has happened', async () => {
    serve(accepted);
    const { container } = show();

    const pipeline = await screen.findByRole('list', { name: 'Pipeline' });
    const steps = within(pipeline).getAllByRole('listitem');
    expect(steps).toHaveLength(6);
    expect(steps.map((step) => step.textContent)).toEqual([
      expect.stringContaining('Requested'),
      expect.stringContaining('Accepted'),
      expect.stringContaining('Picked up'),
      expect.stringContaining('Packaged'),
      expect.stringContaining('Shipped'),
      expect.stringContaining('Delivered'),
    ]);
    expect(steps.filter((step) => step.getAttribute('aria-current') === 'step')).toHaveLength(1);
    expect(steps[1]?.getAttribute('aria-current')).toBe('step');
    // A stage not yet reached says so rather than showing a blank.
    expect(steps[4]?.textContent).toMatch(/not yet/i);
    await expectNoAxeViolations(container);
  });

  // ── what the courier is shown, and when (owner decision, 2026-12-05) ───────────────────────────

  it('shows the town at each end and the item size while the job is only requested', async () => {
    serve(pkg(1));
    show();
    await screen.findByRole('list', { name: 'Pipeline' });

    expect(screen.getByText('Ikeja, Lagos')).toBeDefined();
    expect(screen.getByText('Jos, Plateau')).toBeDefined();
    expect(screen.getAllByText(/full address on accept/i)).toHaveLength(2);
    // Nothing that names anybody, and no way to ask for a number.
    expect(screen.queryByText(/allen avenue/i)).toBeNull();
    expect(screen.queryByText(/chidi/i)).toBeNull();
    expect(screen.queryByRole('button', { name: /number/i })).toBeNull();
  });

  it('shows both addresses, the item and each first name once the job is accepted', async () => {
    serve(accepted);
    show();
    await screen.findByRole('list', { name: 'Pipeline' });

    expect(screen.getByText(/12 Allen Avenue, Beside the bank, Ikeja, Lagos/)).toBeDefined();
    expect(screen.getByText(/5 Rukuba Road, Near the market, Jos, Plateau/)).toBeDefined();
    expect(screen.getByText('Chidi')).toBeDefined();
    expect(screen.getByText('Ada')).toBeDefined();
    expect(screen.getByText('Apple iPhone 15')).toBeDefined();
  });

  it('asks for the seller’s number at the pickup step, and shows it only once asked', async () => {
    const CONTACT = '/logistics/packages/:id/contact';
    serve(accepted, {
      [`POST ${CONTACT}`]: { step: 'PICKUP', firstName: 'Chidi', phone: '+2348031112222' },
    });
    show();
    await screen.findByRole('list', { name: 'Pipeline' });

    // At rest the number is nowhere on the screen: it is not part of the package.
    expect(screen.queryByText(/2348031112222/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /show the seller’s number/i }));

    await waitFor(() => expect(callsTo(api.call, 'post', CONTACT)).toHaveLength(1));
    const [, input] = callsTo(api.call, 'post', CONTACT)[0]!;
    expect(input).toMatchObject({ body: { step: 'PICKUP' } });
    expect((await screen.findByText(/2348031112222/)).getAttribute('href')).toBe('tel:+2348031112222');
  });

  it('asks for the buyer’s number at the delivery step, and for nobody’s in between', async () => {
    const shipped = pkg(1, {
      status: 'SHIPPED',
      acceptedAt: ACCEPTED_AT,
      pickedUpAt: PICKED_UP_AT,
      packagedAt: PACKAGED_AT,
      shippedAt: '2026-11-18T14:00:00.000Z',
      trackingNumber: 'SWD-1',
    });
    serve(shipped);
    show();
    await screen.findByRole('list', { name: 'Pipeline' });
    expect(screen.getByRole('button', { name: /show the buyer’s number/i })).toBeDefined();

    cleanup();
    serve(packaged);
    show();
    await screen.findByRole('list', { name: 'Pipeline' });
    expect(screen.queryByRole('button', { name: /number/i })).toBeNull();
  });

  it('offers exactly the next step, named, and never a skip', async () => {
    serve(accepted, {
      [`POST ${ADVANCE}`]: detail(
        pkg(1, { status: 'PICKED_UP', acceptedAt: ACCEPTED_AT, pickedUpAt: PICKED_UP_AT }),
      ),
    });
    show();
    await screen.findByRole('list', { name: 'Pipeline' });

    expect(screen.queryByRole('button', { name: 'Mark shipped' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Mark picked up' }));

    await waitFor(() => expect(callsTo(api.call, 'post', ADVANCE)).toHaveLength(1));
    const [, input] = callsTo(api.call, 'post', ADVANCE)[0]!;
    expect(input).toEqual({ params: { id: ID }, body: { to: 'PICKED_UP' } });
  });

  it('will not mark a package shipped without the tracking number', async () => {
    serve(packaged, { [`POST ${ADVANCE}`]: detail(pkg(1, { status: 'SHIPPED' })) });
    const { container } = show();
    await screen.findByRole('list', { name: 'Pipeline' });

    fireEvent.click(screen.getByRole('button', { name: 'Mark shipped' }));
    expect(await screen.findByText(/enter the tracking number/i)).toBeDefined();
    expect(callsTo(api.call, 'post', ADVANCE)).toHaveLength(0);
    await expectNoAxeViolations(container);
  });

  it('sends the tracking number with the move once it has one', async () => {
    serve(packaged, {
      [`POST ${ADVANCE}`]: detail(
        pkg(1, {
          status: 'SHIPPED',
          acceptedAt: ACCEPTED_AT,
          pickedUpAt: PICKED_UP_AT,
          packagedAt: PACKAGED_AT,
          shippedAt: '2026-11-18T15:00:00.000Z',
          trackingNumber: 'SWD-4471028',
        }),
      ),
    });
    show();
    await screen.findByRole('list', { name: 'Pipeline' });

    fireEvent.change(screen.getByLabelText('Tracking number'), { target: { value: ' SWD-4471028 ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Mark shipped' }));

    await waitFor(() => expect(callsTo(api.call, 'post', ADVANCE)).toHaveLength(1));
    const [, input] = callsTo(api.call, 'post', ADVANCE)[0]!;
    expect(input).toEqual({ params: { id: ID }, body: { to: 'SHIPPED', trackingNumber: 'SWD-4471028' } });
  });

  it('still renders the platform’s own words when it refuses the tracking number anyway', async () => {
    serve(packaged, {
      [`POST ${ADVANCE}`]: () =>
        Promise.reject(
          problem('VALIDATION_FAILED', 422, {
            errors: [{ path: 'trackingNumber', message: 'Enter the tracking number' }],
          }),
        ),
    });
    show();
    await screen.findByRole('list', { name: 'Pipeline' });

    fireEvent.change(screen.getByLabelText('Tracking number'), { target: { value: 'SWD-4471028' } });
    fireEvent.click(screen.getByRole('button', { name: 'Mark shipped' }));

    expect(await screen.findByText('Enter the tracking number')).toBeDefined();
  });

  it('uses the delivery endpoint for the last step', async () => {
    serve(
      pkg(1, {
        status: 'SHIPPED',
        acceptedAt: ACCEPTED_AT,
        pickedUpAt: PICKED_UP_AT,
        packagedAt: PACKAGED_AT,
        shippedAt: '2026-11-18T15:00:00.000Z',
        trackingNumber: 'SWD-4471028',
      }),
      { [`POST ${DELIVER}`]: detail(pkg(1, { status: 'DELIVERED' })) },
    );
    show();
    await screen.findByRole('list', { name: 'Pipeline' });

    fireEvent.click(screen.getByRole('button', { name: 'Mark delivered' }));
    await waitFor(() => expect(callsTo(api.call, 'post', DELIVER)).toHaveLength(1));
    expect(callsTo(api.call, 'post', DELIVER)[0]![1]).toEqual({ params: { id: ID } });
  });

  it('tells an out-of-order move what the package actually is, and re-reads it', async () => {
    serve(accepted, {
      [`POST ${ADVANCE}`]: () =>
        Promise.reject(
          problem('INVALID_TRANSITION', 409, { from: 'SHIPPED', to: 'PICKED_UP', next: 'DELIVERED' }),
        ),
    });
    show();
    await screen.findByRole('list', { name: 'Pipeline' });
    const reads = callsTo(api.call, 'get', ONE).length;

    fireEvent.click(screen.getByRole('button', { name: 'Mark picked up' }));

    expect(await screen.findByText('This package has already moved on')).toBeDefined();
    expect(screen.getByText(/it is shipped now/i)).toBeDefined();
    expect(screen.getByText(/next step is delivered/i)).toBeDefined();
    // Not a dead button: the screen goes back to the platform for the truth.
    await waitFor(() => expect(callsTo(api.call, 'get', ONE).length).toBeGreaterThan(reads));
  });

  it('shows a refusal with its reason, and offers nothing more to do', async () => {
    serve(
      pkg(1, {
        status: 'REJECTED',
        rejectedAt: '2026-11-17T08:45:00.000Z',
        rejectionReason: 'Outside our delivery area — we do not run to Epe.',
      }),
    );
    const { container } = show();
    await screen.findByRole('list', { name: 'Pipeline' });

    // Once in the refusal banner, once in the history: both are the company's own words.
    expect(screen.getAllByText(/outside our delivery area/i).length).toBeGreaterThan(0);
    for (const name of [
      'Accept',
      'Reject',
      'Mark picked up',
      'Mark packaged',
      'Mark shipped',
      'Mark delivered',
    ]) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
    expect(screen.getByText(/nothing else can be recorded/i)).toBeDefined();
    await expectNoAxeViolations(container);
  });

  it('puts accept and reject on a package still only requested', async () => {
    serve(pkg(1));
    show();
    await screen.findByRole('list', { name: 'Pipeline' });
    expect(screen.getByRole('button', { name: 'Accept' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Reject' })).toBeDefined();
  });

  it('withholds every action while the company is disabled', async () => {
    serve(accepted);
    show(disabled());
    await screen.findByRole('list', { name: 'Pipeline' });
    expect(screen.queryByRole('button', { name: 'Mark picked up' })).toBeNull();
    expect(screen.getByText(/while your company is disabled/i)).toBeDefined();
  });

  it('lists what has happened to the package, oldest first', async () => {
    serve(packaged);
    show();
    const history = await screen.findByRole('region', { name: 'History' });
    const lines = within(history).getAllByRole('listitem');
    expect(lines.map((line) => line.textContent)).toEqual([
      expect.stringContaining('Requested'),
      expect.stringContaining('Accepted'),
      expect.stringContaining('Picked up'),
      expect.stringContaining('Packaged'),
    ]);
  });

  it('treats a package this company cannot see as simply not here', async () => {
    answer(api.call, { [`GET ${ONE}`]: () => Promise.reject(problem('NOT_FOUND', 404)) });
    const { container } = show();
    expect(await screen.findByText('That package is not here')).toBeDefined();
    expect(screen.getByRole('link', { name: 'Back to packages' }).getAttribute('href')).toBe('/packages');
    await expectNoAxeViolations(container);
  });

  it('offers the one thing that helps when the read fails for another reason', async () => {
    answer(api.call, { [`GET ${ONE}`]: () => Promise.reject(problem('INTERNAL', 500)) });
    show();
    expect(await screen.findByText('We could not load this package')).toBeDefined();

    serve(accepted);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('list', { name: 'Pipeline' })).toBeDefined();
  });

  it('says the device is offline', async () => {
    serve(accepted);
    show();
    await screen.findByRole('list', { name: 'Pipeline' });
    setOnline(false);
    expect(await screen.findByText(/you’re offline/i)).toBeDefined();
  });
});
