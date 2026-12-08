// @vitest-environment jsdom
// F-026: Ship Order (Seller-3), its locked state (X1) and the evidence form (X2). Which options exist is the
// platform's answer; this screen draws the list it is given and works out nothing itself. All three branches
// are built: Park (F-062), a logistics company (F-066) and the seller's own arrangement.
import { ProblemError } from '@komtru/api-client';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));

afterEach(cleanup);
beforeEach(() => {
  api.call.mockReset();
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response('{}', { status: 200 }))),
  );
});

const problem = (code: string, httpStatus: number, detail?: string) =>
  new ProblemError(
    { type: 'about:blank', title: 'Reworded', status: httpStatus, code, ...(detail ? { detail } : {}) },
    {
      status: httpStatus,
      requestId: undefined,
      replayed: false,
      retryAfterMs: undefined,
      rateLimit: undefined,
    },
    false,
  );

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

const uploads = {
  'POST /files/upload-url': {
    fileId: id(55),
    cloudName: 'komtru',
    uploadUrl: 'https://upload.test/x',
    params: { signature: 's' },
    maxBytes: 5_000_000,
    expiresAt: '2026-11-11T12:00:00.000Z',
  },
  'POST /files/:id/finalize': { fileId: id(55), uploadState: 'PENDING' },
};

const serve = (trade: unknown, more: Record<string, unknown> = {}) =>
  answerWith(api.call, {
    'GET /trades/:id': trade,
    'GET /trades/:id/ship-options': OPTIONS,
    'GET /trades/:id/delivery-deadline': deliveryDeadline(),
    ...uploads,
    ...more,
  });

const show = () => renderWithApi(api.call, <ShipOrder id={id(1)} />);

/**
 * The screen with the seller's own arrangement chosen.
 *
 * Since F-066 the ship step opens on the chooser — every way the platform listed, including the
 * ones it says are unavailable — so a test about the waybill form has to make that choice first,
 * exactly as a seller does. It used to land on the form directly whenever Park was unavailable.
 */
const showForm = async () => {
  const rendered = show();
  fireEvent.click(await screen.findByLabelText(/Arrange it myself/));
  await screen.findByLabelText('Waybill number');
  return rendered;
};

const fill = (container: HTMLElement) => {
  fireEvent.change(screen.getByLabelText('Waybill number'), { target: { value: 'KT-883192' } });
  fireEvent.change(screen.getByLabelText('Driver or rider phone'), { target: { value: '08012345678' } });
  fireEvent.change(screen.getByLabelText('Vehicle registration plate'), { target: { value: 'lsr 123 ab' } });
  const input = container.querySelector<HTMLInputElement>('input[type="file"]');
  fireEvent.change(input as HTMLInputElement, {
    target: { files: [new File(['x'], 'receipt.jpg', { type: 'image/jpeg' })] },
  });
};

describe('X1: dispatch locked until escrow is funded', () => {
  it('says the buyer has not funded it, locks dispatch and never asks the platform for options', async () => {
    serve(workspaceTrade('PENDING_PAYMENT', 'SELLER'));
    const { container } = show();
    expect(await screen.findByText(/Dispatch Locked/)).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'KMT-9042800-NG' })).toBeTruthy();
    expect(screen.getByText(/Amaka B\. hasn’t funded this trade yet/)).toBeTruthy();
    const steps = screen.getByRole('list', { name: 'Where this trade stands' });
    expect(within(steps).getByText('Agreement reached')).toBeTruthy();
    expect(within(steps).getByText('Not yet funded')).toBeTruthy();
    expect(within(steps).getByText('Locked until funded')).toBeTruthy();
    const locked = screen.getByRole<HTMLButtonElement>('button', { name: 'Dispatch locked' });
    expect(locked.disabled).toBe(true);
    expect(callsTo(api.call, 'GET', '/trades/:id/ship-options')).toHaveLength(0);
    expect(screen.queryByLabelText('Waybill number')).toBeNull();
    await expectNoAxeViolations(container, SHELL_RULES);
  });
});

describe('Seller-3 and X2: ship it yourself, with proof', () => {
  it('asks for the four pieces of evidence, and keeps Mark as shipped shut until all are given', async () => {
    serve(workspaceTrade('FUNDED', 'SELLER'));
    const { container } = await showForm();
    expect(screen.getByLabelText('Waybill number')).toBeTruthy();
    expect(screen.getByText('Funds are protected. Ship to release them to you.')).toBeTruthy();
    expect(screen.getByText('Apple iPhone 13 Pro')).toBeTruthy();
    // The chooser offered Park and said why it was refused; once the seller has picked their own
    // arrangement the form is about that arrangement only, and nothing here mentions a hub PIN.
    expect(screen.queryByText(/Park/)).toBeNull();
    expect(screen.queryByText(/PIN/i)).toBeNull();
    // `handover` used to be refused alongside the PIN, and that is now too blunt: the phone draws
    // DX-19's "Handover checklist" since the phone's own dispatch step stopped being routed to, and
    // it has nothing to do with a Park hub. The PIN is the thing this guard is really about.
    expect(screen.getByRole('group', { name: 'Handover checklist' })).toBeTruthy();
    const submit = screen.getByRole<HTMLButtonElement>('button', { name: 'Mark as shipped' });
    expect(submit.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Waybill number'), { target: { value: 'KT-883192' } });
    expect(submit.disabled).toBe(true);
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('uploads the receipt privately, ships with the platform’s ids and shows the trade as shipped', async () => {
    serve(workspaceTrade('FUNDED', 'SELLER'), {
      'POST /trades/:id/ship/self-arranged': workspaceTrade('SHIPPED', 'SELLER'),
    });
    const { container } = await showForm();
    fill(container);
    await waitFor(() => {
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Mark as shipped' }).disabled).toBe(false);
    });
    // PROOF_OF_DELIVERY, not OTHER. This assertion used to require the pair the platform refuses:
    // `OTHER` may only be PRIVATE_OWNER or INTERNAL_ONLY, so the upload it described returned 403
    // every time and the test still passed, because it checked what was sent rather than what came
    // back. `UploadTarget` in @komtru/shared-types makes the old pair a compile error.
    expect(callsTo(api.call, 'POST', '/files/upload-url')[0]?.body).toEqual({
      category: 'PROOF_OF_DELIVERY',
      visibility: 'PRIVATE_CASE',
      contentType: 'image/jpeg',
    });
    // The receipt is shown as the person's own file, never as an id.
    expect(screen.getAllByText('receipt.jpg').length).toBeGreaterThan(0);
    expect(container.textContent).not.toContain(id(55));

    fireEvent.click(screen.getByRole('button', { name: 'Mark as shipped' }));
    expect(await screen.findByRole('heading', { name: 'Marked as shipped' })).toBeTruthy();
    const body = callsTo(api.call, 'POST', '/trades/:id/ship/self-arranged')[0];
    expect(body?.params).toEqual({ id: id(1) });
    expect(body?.body).toEqual({
      waybillNumber: 'KT-883192',
      receiptFileId: id(55),
      driverPhone: '08012345678',
      vehiclePlate: 'LSR 123 AB',
    });
    expect(
      screen.getAllByRole('link', { name: 'Back to the trade' }).map((a) => a.getAttribute('href')),
    ).toEqual([`/trade/${id(1)}`, `/trade/${id(1)}`]);
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('says why when the platform refuses the receipt, and keeps what was typed', async () => {
    serve(workspaceTrade('FUNDED', 'SELLER'), {
      'POST /trades/:id/ship/self-arranged': problem(
        'VALIDATION_FAILED',
        422,
        'Attach your own finished photo upload of the waybill receipt, not used anywhere else.',
      ),
    });
    const { container } = await showForm();
    fill(container);
    await waitFor(() => {
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Mark as shipped' }).disabled).toBe(false);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Mark as shipped' }));
    expect(await screen.findByText(/Attach your own finished photo upload/)).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>('Waybill number').value).toBe('KT-883192');
  });

  it('says a failed upload did not attach, and lets the seller add the receipt again', async () => {
    serve(workspaceTrade('FUNDED', 'SELLER'), {
      'POST /files/upload-url': problem('INTERNAL', 500),
    });
    const { container } = await showForm();
    fill(container);
    expect(await screen.findByText(/receipt\.jpg didn’t upload/)).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Mark as shipped' }).disabled).toBe(true);
  });

  it('reads the platform’s own words when the ship options cannot be had', async () => {
    serve(workspaceTrade('FUNDED', 'SELLER'), {
      'GET /trades/:id/ship-options': problem(
        'CONFLICT',
        409,
        'The delivery deadline has passed, so this trade can no longer be shipped.',
      ),
    });
    show();
    expect(await screen.findByText(/delivery deadline has passed/)).toBeTruthy();
    expect(screen.queryByLabelText('Waybill number')).toBeNull();
  });

  it('says plainly when the platform offers no way to ship that the app can do', async () => {
    serve(workspaceTrade('FUNDED', 'SELLER'), {
      'GET /trades/:id/ship-options': { ...OPTIONS, options: [OPTIONS.options[0]] },
    });
    show();
    expect(await screen.findByText(/Shipping with your own arrangement isn’t available/)).toBeTruthy();
  });
});

describe('who and when', () => {
  it('tells the buyer that only the seller ships, without reading the options', async () => {
    serve(workspaceTrade('FUNDED', 'BUYER'));
    show();
    expect(await screen.findByText('Only the seller ships a trade.')).toBeTruthy();
    expect(callsTo(api.call, 'GET', '/trades/:id/ship-options')).toHaveLength(0);
  });

  it('shows a trade already on its way as shipped, with no form', async () => {
    serve(workspaceTrade('SHIPPED', 'SELLER'));
    show();
    expect(await screen.findByRole('heading', { name: 'Marked as shipped' })).toBeTruthy();
    expect(screen.queryByLabelText('Waybill number')).toBeNull();
  });

  it('says a closed trade is not waiting to be shipped', async () => {
    serve(workspaceTrade('CANCELLED_REFUNDED', 'SELLER'));
    show();
    expect(await screen.findByText('This trade isn’t waiting to be shipped.')).toBeTruthy();
  });

  it('says so and offers a retry when the trade cannot be read', async () => {
    serve(problem('INTERNAL', 500));
    show();
    expect(await screen.findByText('Couldn’t open this trade')).toBeTruthy();
  });
});

const withErrors = (code: string, httpStatus: number, errors: { path: string; message: string }[]) =>
  new ProblemError(
    { type: 'about:blank', title: 'Reworded', status: httpStatus, code, errors },
    {
      status: httpStatus,
      requestId: undefined,
      replayed: false,
      retryAfterMs: undefined,
      rateLimit: undefined,
    },
    false,
  );

describe('checks the evidence the way the platform does, before sending it', () => {
  it('names a phone number the platform would refuse, and keeps shipping shut', async () => {
    serve(workspaceTrade('FUNDED', 'SELLER'));
    const { container } = await showForm();
    fill(container);
    const phone = screen.getByLabelText<HTMLInputElement>('Driver or rider phone');
    fireEvent.change(phone, { target: { value: '12345' } });
    fireEvent.blur(phone);
    expect(await screen.findByText('Enter the driver or rider phone number')).toBeTruthy();
    expect(phone.getAttribute('aria-invalid')).toBe('true');
    expect(phone.getAttribute('aria-describedby')).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Mark as shipped' }).disabled).toBe(true);
    });
    fireEvent.change(phone, { target: { value: '+234 801 234 5678' } });
    await waitFor(() => {
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Mark as shipped' }).disabled).toBe(false);
    });
    expect(screen.queryByText('Enter the driver or rider phone number')).toBeNull();
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('names a plate the platform would refuse, and a waybill with characters it does not allow', async () => {
    serve(workspaceTrade('FUNDED', 'SELLER'));
    const { container } = await showForm();
    fill(container);
    const plate = screen.getByLabelText<HTMLInputElement>('Vehicle registration plate');
    fireEvent.change(plate, { target: { value: '#!' } });
    fireEvent.blur(plate);
    expect(await screen.findByText('Enter the vehicle registration plate')).toBeTruthy();
    const waybill = screen.getByLabelText<HTMLInputElement>('Waybill number');
    fireEvent.change(waybill, { target: { value: 'KT*883' } });
    fireEvent.blur(waybill);
    expect(await screen.findByText('Use letters, digits and - / . _ only')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Mark as shipped' }).disabled).toBe(true);
  });

  it('shows the platform’s field errors beside the fields when it refuses with a 422', async () => {
    serve(workspaceTrade('FUNDED', 'SELLER'), {
      'POST /trades/:id/ship/self-arranged': withErrors('VALIDATION_FAILED', 422, [
        { path: 'driverPhone', message: 'Enter the driver or rider phone number' },
      ]),
    });
    const { container } = await showForm();
    fill(container);
    await waitFor(() => {
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Mark as shipped' }).disabled).toBe(false);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Mark as shipped' }));
    expect(await screen.findByText('Enter the driver or rider phone number')).toBeTruthy();
    expect(screen.getByLabelText('Driver or rider phone').getAttribute('aria-invalid')).toBe('true');
  });
});

describe('when the platform says the trade has moved on', () => {
  it('reads the trade again on a 409 and lets its status decide the screen', async () => {
    let reads = 0;
    serve(workspaceTrade('FUNDED', 'SELLER'), {
      'GET /trades/:id': () => {
        reads += 1;
        return reads === 1 ? workspaceTrade('FUNDED', 'SELLER') : workspaceTrade('SHIPPED', 'SELLER');
      },
      'GET /trades/:id/ship-options': problem('CONFLICT', 409, 'This trade has already been shipped.'),
    });
    show();
    expect(await screen.findByRole('heading', { name: 'Marked as shipped' }, { timeout: 4000 })).toBeTruthy();
    expect(reads).toBeGreaterThan(1);
  });
});

describe('X1 by status', () => {
  it('says a trade not yet accepted is not accepted yet, and leads the seller back to respond', async () => {
    serve(workspaceTrade('AWAITING_ACCEPTANCE', 'SELLER', { awaiting: 'YOU' }));
    show();
    expect(await screen.findByText(/hasn’t been accepted yet/)).toBeTruthy();
    expect(screen.queryByText(/hasn’t funded/)).toBeNull();
    const respond = screen.getByRole('link', { name: 'Respond to this request' });
    expect(respond.getAttribute('href')).toBe(`/trade/${id(1)}`);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Dispatch locked' }).disabled).toBe(true);
  });

  it('says a proposal still being agreed is not agreed yet', async () => {
    serve(workspaceTrade('PENDING_COUNTERPARTY', 'SELLER'));
    show();
    expect(await screen.findByText(/hasn’t been agreed yet/)).toBeTruthy();
  });
});

describe('after shipping: report delivery', () => {
  it('lets the seller tell the buyer it arrived, then shows the report', async () => {
    serve(workspaceTrade('SHIPPED', 'SELLER'), {
      'POST /trades/:id/report-delivered': workspaceTrade('UNCONFIRMED_DELIVERY', 'SELLER'),
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Report delivery' }));
    expect(await screen.findByRole('heading', { name: 'Delivery reported' })).toBeTruthy();
    expect(callsTo(api.call, 'POST', '/trades/:id/report-delivered')[0]?.params).toEqual({ id: id(1) });
    expect(screen.queryByRole('button', { name: 'Report delivery' })).toBeNull();
  });

  it('says why when reporting fails, as an alert', async () => {
    serve(workspaceTrade('SHIPPED', 'SELLER'), {
      'POST /trades/:id/report-delivered': problem('INTERNAL', 500, 'Try again in a moment.'),
    });
    const { container } = show();
    fireEvent.click(await screen.findByRole('button', { name: 'Report delivery' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Try again in a moment.');
    await expectNoAxeViolations(container, SHELL_RULES);
  });
});

describe('the receipt picker', () => {
  it('names the file it would remove, and announces an upload in progress', async () => {
    serve(workspaceTrade('FUNDED', 'SELLER'));
    const { container } = await showForm();
    fill(container);
    expect(await screen.findByRole('button', { name: /^Remove\s*receipt\.jpg$/ })).toBeTruthy();
  });

  it('reports a failed upload as an alert', async () => {
    serve(workspaceTrade('FUNDED', 'SELLER'), { 'POST /files/upload-url': problem('INTERNAL', 500) });
    const { container } = await showForm();
    fill(container);
    expect((await screen.findByRole('alert')).textContent).toContain('receipt.jpg');
  });
});

// --- the Park branch (F-062) --------------------------------------------------------------------

const PARK_CITY = id(71);
const PARK_HUB = {
  id: id(60),
  code: 'H-JIB-004',
  name: 'Jibowu Park Hub',
  branch: 'Jibowu',
  cityId: PARK_CITY,
  addressLine: '12 Ikorodu Road, Jibowu',
  landmark: 'Beside the bus terminal',
  operatingHours: 'Mon to Sat, 7am to 7pm',
};

const PARK_OPTIONS = {
  ...OPTIONS,
  options: [{ kind: 'PARK', label: 'Park Hub Transit', available: true, reason: null }, OPTIONS.options[1]],
};

const parkTrade = () =>
  workspaceTrade('FUNDED', 'SELLER', {
    terms: {
      ...workspaceTrade('FUNDED', 'SELLER').terms,
      deliveryAddress: { street: '5 Adeola Odeku', landmark: 'Victoria Island', city_id: PARK_CITY },
    },
  });

const servePark = (more: Record<string, unknown> = {}) =>
  serve(parkTrade(), {
    'GET /trades/:id/ship-options': PARK_OPTIONS,
    'GET /park/coverage/cities/:cityId/hubs': {
      items: [PARK_HUB],
      page: 1,
      limit: 50,
      total: 1,
      hasMore: false,
    },
    ...more,
  });

describe('X2: shipping through a Park hub', () => {
  it('offers the choice, sends the chosen hub and hands back the seller’s own drop-off PIN', async () => {
    servePark({
      'POST /trades/:id/ship/park': {
        parcel: {
          id: id(61),
          status: 'AWAITING_SOURCE_DROPOFF',
          dropoffPin: '4471',
          dropoffHub: PARK_HUB,
          collectionHub: PARK_HUB,
        },
      },
    });
    const { container } = show();

    expect(await screen.findByText('How will you send it?')).toBeTruthy();
    fireEvent.click(screen.getByLabelText(/Through a Park hub/));
    expect(await screen.findByText('Jibowu Park Hub')).toBeTruthy();
    // The hub list is asked for the buyer's own city, which is the city they can reach.
    expect(callsTo(api.call, 'GET', '/park/coverage/cities/:cityId/hubs')[0]?.params).toEqual({
      cityId: PARK_CITY,
    });
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Use this hub' }).disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/Jibowu Park Hub/));
    await expectNoAxeViolations(container, SHELL_RULES);
    fireEvent.click(screen.getByRole('button', { name: 'Use this hub' }));

    expect(await screen.findByText('Hub chosen — drop it off next')).toBeTruthy();
    expect(screen.getByText('4471')).toBeTruthy();
    expect(screen.getByText('12 Ikorodu Road, Jibowu · Beside the bus terminal')).toBeTruthy();
    expect(callsTo(api.call, 'POST', '/trades/:id/ship/park')[0]?.body).toEqual({
      destinationHubId: PARK_HUB.id,
    });
    // The trade has not shipped: the seller still has the item until an agent logs it in.
    expect(screen.queryByText(/Marked as shipped/)).toBeNull();
    // C23: no money on the Park path.
    expect(container.textContent).not.toContain('handling fee');
  });

  it('says so when no hub in the city is taking parcels, and sends nothing', async () => {
    servePark({
      'GET /park/coverage/cities/:cityId/hubs': { items: [], page: 1, limit: 50, total: 0, hasMore: false },
    });
    show();
    fireEvent.click(await screen.findByLabelText(/Through a Park hub/));
    expect(await screen.findByText('No hub is taking parcels in that city right now')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Use this hub' }).disabled).toBe(true);
    expect(callsTo(api.call, 'POST', '/trades/:id/ship/park')).toHaveLength(0);
  });

  it('keeps the hub choice and says why when the platform refuses', async () => {
    servePark({
      'POST /trades/:id/ship/park': problem(
        'PARK_NOT_AVAILABLE_IN_CITY',
        409,
        'No hub in that city is taking parcels right now.',
      ),
    });
    show();
    fireEvent.click(await screen.findByLabelText(/Through a Park hub/));
    fireEvent.click(await screen.findByLabelText(/Jibowu Park Hub/));
    fireEvent.click(screen.getByRole('button', { name: 'Use this hub' }));
    expect((await screen.findByRole('alert')).textContent).toContain('taking parcels');
    expect(screen.queryByText('Hub chosen — drop it off next')).toBeNull();
  });

  it('lets the seller go back to shipping it themselves', async () => {
    servePark();
    show();
    fireEvent.click(await screen.findByLabelText(/Through a Park hub/));
    fireEvent.click(await screen.findByRole('button', { name: 'Ship it myself instead' }));
    expect(await screen.findByText('How will you send it?')).toBeTruthy();
    fireEvent.click(screen.getByLabelText(/Arrange it myself/));
    expect(await screen.findByLabelText('Waybill number')).toBeTruthy();
  });
});

// ------------------------------------------------------------------------------------------------
// F-066: the seller's half of ship-to-company, and the chooser that leads to it.
//
// The defect these hold: a seller whose cities no Park hub covers was shown the self-arranged form
// and nothing else — no Park row, no courier row — because the chooser only rendered when Park was
// available and a COMPANY option was dropped on the floor. The server has always sent all three.
// ------------------------------------------------------------------------------------------------

const GIG = { kind: 'COMPANY', companyId: id(31), name: 'GIG Logistics', available: true };

/** Park refused for this trade's cities, one courier on offer, and the seller's own arrangement. */
const WITH_COMPANY = { ...OPTIONS, options: [OPTIONS.options[0], GIG, OPTIONS.options[1]] };

const serveCompany = (more: Record<string, unknown> = {}, options: unknown = WITH_COMPANY) =>
  serve(workspaceTrade('FUNDED', 'SELLER'), { 'GET /trades/:id/ship-options': options, ...more });

describe('F-066: every way to ship is shown, available or not', () => {
  it('draws Park disabled with the platform’s reason instead of hiding it, and lists the courier', async () => {
    serveCompany();
    const { container } = show();
    expect(await screen.findByText('How will you send it?')).toBeTruthy();
    const park = screen.getByLabelText<HTMLInputElement>(/Through a Park hub/);
    expect(park.disabled).toBe(true);
    expect(screen.getByText("Park isn't available in Ikeja yet")).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>(/GIG Logistics/).disabled).toBe(false);
    expect(screen.getByLabelText<HTMLInputElement>(/Arrange it myself/).disabled).toBe(false);
    // The form is behind the choice now, not in front of it.
    expect(screen.queryByLabelText('Waybill number')).toBeNull();
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('cannot be talked into Park when the platform refused it: clicking sends nothing', async () => {
    serveCompany();
    show();
    fireEvent.click(await screen.findByLabelText(/Through a Park hub/));
    // Still the chooser, and no hub list was ever asked for.
    expect(screen.getByText('How will you send it?')).toBeTruthy();
    expect(callsTo(api.call, 'GET', '/park/coverage/cities/:cityId/hubs')).toHaveLength(0);
  });

  it('asks the company the seller picked, by id, and says the trade has not shipped', async () => {
    serveCompany({
      'POST /trades/:id/ship/company': {
        ...workspaceTrade('FUNDED', 'SELLER'),
        package: { id: id(41), status: 'REQUESTED', companyId: id(31), companyName: 'GIG Logistics' },
      },
    });
    const { container } = show();
    fireEvent.click(await screen.findByLabelText(/GIG Logistics/));
    fireEvent.click(await screen.findByRole('button', { name: 'Ask GIG Logistics to collect it' }));

    expect(await screen.findByText('Waiting for GIG Logistics')).toBeTruthy();
    expect(callsTo(api.call, 'POST', '/trades/:id/ship/company')[0]?.body).toEqual({ companyId: id(31) });
    // Asking is not shipping: the item is still with the seller until a courier has it.
    expect(screen.queryByText(/Marked as shipped/)).toBeNull();
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('shows the wait on a reload, rather than offering the choice all over again', async () => {
    serveCompany(
      {},
      {
        ...WITH_COMPANY,
        requested: { packageId: id(41), companyId: id(31), status: 'REQUESTED' },
      },
    );
    show();
    expect(await screen.findByText('Waiting for GIG Logistics')).toBeTruthy();
    expect(screen.queryByText('How will you send it?')).toBeNull();
    expect(screen.queryByLabelText('Waybill number')).toBeNull();
  });

  it('uses the platform’s words when it refuses the company, and keeps the seller on the choice', async () => {
    serveCompany({
      'POST /trades/:id/ship/company': problem(
        'COMPANY_UNAVAILABLE',
        409,
        'GIG Logistics is not taking shipments right now. Choose another company, or arrange your own shipping.',
      ),
    });
    show();
    fireEvent.click(await screen.findByLabelText(/GIG Logistics/));
    fireEvent.click(await screen.findByRole('button', { name: 'Ask GIG Logistics to collect it' }));
    expect((await screen.findByRole('alert')).textContent).toContain('not taking shipments right now');
    expect(screen.queryByText('Waiting for GIG Logistics')).toBeNull();
  });

  it('lets the seller change their mind before asking anyone', async () => {
    serveCompany();
    show();
    fireEvent.click(await screen.findByLabelText(/GIG Logistics/));
    fireEvent.click(await screen.findByRole('button', { name: 'Choose another way' }));
    expect(await screen.findByText('How will you send it?')).toBeTruthy();
    fireEvent.click(screen.getByLabelText(/Arrange it myself/));
    expect(await screen.findByLabelText('Waybill number')).toBeTruthy();
    expect(callsTo(api.call, 'POST', '/trades/:id/ship/company')).toHaveLength(0);
  });
});
