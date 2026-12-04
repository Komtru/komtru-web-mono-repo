// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IncidentScreen } from '../src/screens/IncidentScreen';
import { InspectScreen } from '../src/screens/InspectScreen';
import { ParcelScreen } from '../src/screens/ParcelScreen';
import { composeNote } from '../src/hubs/incident';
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

const HELD = parcel('AT_DESTINATION_HUB', { tradeCode: 'KMT-88304' });
const PHOTO = id(900);
const pin = { issued: true, verified: false, locked: false, attemptsRemaining: 3 };
const detail = (p: ReturnType<typeof parcel>) => ({
  ...p,
  hub: assignment(HUB_A, 'Jibowu Park Hub', 'H-JIB-004').hub,
  pins: { DROPOFF: { ...pin, verified: true }, PICKUP: pin },
});
const parcelRoutes = (p: ReturnType<typeof parcel>) => [
  on('GET', new RegExp(`/park/agent/parcels/${p.id}$`), () => json(detail(p))),
  on('GET', new RegExp(`/park/agent/parcels/${p.id}/events$`), () =>
    json({
      items: [
        {
          id: id(950),
          kind: 'ARRIVAL_LOGGED',
          sealState: null,
          photoFileId: null,
          hubId: HUB_A,
          actorAgentId: null,
          detail: {},
          occurredAt: '2026-12-01T09:00:00.000Z',
        },
      ],
      page: 1,
      limit: 50,
      total: 1,
    }),
  ),
  on('GET', '/park/agent/parcels', () => json({ items: [p], page: 1, limit: 100, total: 1 })),
  on('POST', /\/evidence$/, () =>
    json({
      fileId: PHOTO,
      hubId: HUB_A,
      cloudName: 'komtru',
      uploadUrl: 'https://upload.test/v1',
      params: { signature: 's' },
      maxBytes: 100000,
      expiresAt: '2026-12-01T10:00:00.000Z',
    }),
  ),
  on('POST', /\/finalize$/, () => json({ fileId: PHOTO, hubId: HUB_A, uploadState: 'READY' }, 202)),
];

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response('{}', { status: 200 }))),
  );
  URL.createObjectURL = vi.fn(() => 'blob:preview');
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const takePhoto = async (label: string) => {
  const input = await screen.findByLabelText(label);
  fireEvent.change(input, { target: { files: [new File(['x'], 'p.jpg', { type: 'image/jpeg' })] } });
  await screen.findByRole('button', { name: 'Retake photo' });
};

describe('inspection (U3, U6)', () => {
  it('will not save without a photo, then sends seal, photo and note under one key', async () => {
    const p = platform([
      ...parcelRoutes(HELD),
      on('POST', /\/inspections$/, () =>
        json({
          parcelId: HELD.id,
          status: 'AT_DESTINATION_HUB',
          hubId: HUB_A,
          replayed: false,
          caseId: null,
        }),
      ),
    ]);
    client = p.client;
    const { container } = renderFrame(client, <InspectScreen id={HELD.id} />, { title: 'Inspect' });
    await screen.findByText('Package seal condition');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save inspection' }).disabled).toBe(true);
    await takePhoto('Photo of the parcel on arrival');
    fireEvent.change(screen.getByLabelText('Note (optional)'), { target: { value: 'Corner dry' } });
    await expectNoAxeViolations(container);
    fireEvent.click(screen.getByRole('button', { name: 'Save inspection' }));

    expect(await screen.findByText('Inspection saved')).toBeTruthy();
    const write = p.writes.find((w) => w.path.endsWith('/inspections'));
    expect(write?.body).toEqual({ sealState: 'INTACT', photoFileId: PHOTO, note: 'Corner dry' });
    expect(write?.key).toBeTruthy();
    expect(JSON.stringify(write?.body)).not.toMatch(/occurredAt|timestamp|hubId/);
  });

  it('draws "Damage logged" from the server answer, not from the tap', async () => {
    const p = platform([
      ...parcelRoutes(HELD),
      on('POST', /\/inspections$/, () =>
        json({ parcelId: HELD.id, status: 'EXCEPTION', hubId: HUB_A, replayed: false, caseId: id(777) }),
      ),
    ]);
    client = p.client;
    renderFrame(client, <InspectScreen id={HELD.id} />);
    await screen.findByText('Package seal condition');
    fireEvent.click(screen.getByLabelText(/Damaged — dented/));
    await takePhoto('Photo of the parcel on arrival');
    fireEvent.click(screen.getByRole('button', { name: 'Save inspection' }));
    expect(await screen.findByText('Damage logged')).toBeTruthy();
    expect(screen.getByText('This parcel is now locked at your hub')).toBeTruthy();
    expect(screen.getByText('Nothing further — TrustOps takes it from here')).toBeTruthy();
    expect(screen.getByText(id(777))).toBeTruthy();
  });

  it('shows damage as pending, not logged, while the request waits offline', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const p = platform(parcelRoutes(HELD));
    client = p.client;
    renderFrame(client, <InspectScreen id={HELD.id} />);
    await screen.findByText('Package seal condition');
    fireEvent.click(screen.getByLabelText(/Damaged — dented/));
    await takePhoto('Photo of the parcel on arrival');
    fireEvent.click(screen.getByRole('button', { name: 'Save inspection' }));
    expect((await screen.findAllByText('Waiting to send')).length).toBeGreaterThan(0);
    expect(screen.queryByText('Damage logged')).toBeNull();
    expect(p.writes.some((w) => w.path.endsWith('/inspections'))).toBe(false);
  });

  it('keeps the form and says so when the server refuses, e.g. the photo is not ready', async () => {
    client = platform([
      ...parcelRoutes(HELD),
      on('POST', /\/inspections$/, () =>
        problem(422, 'VALIDATION_FAILED', 'That photo cannot be used as custody evidence', {
          detail: 'The photo has not finished uploading yet. Wait a moment and retry.',
        }),
      ),
    ]).client;
    renderFrame(client, <InspectScreen id={HELD.id} />);
    await screen.findByText('Package seal condition');
    await takePhoto('Photo of the parcel on arrival');
    fireEvent.click(screen.getByRole('button', { name: 'Save inspection' }));
    expect(await screen.findByText(/has not finished uploading/)).toBeTruthy();
    expect(screen.queryByText('Inspection saved')).toBeNull();
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('refuses an agent without can_inspect, who sees no form', async () => {
    client = platform(parcelRoutes(HELD), ME, [
      assignment(HUB_A, 'Jibowu Park Hub', 'H-JIB-004', { canInspect: false }),
    ]).client;
    renderFrame(client, <InspectScreen id={HELD.id} />);
    expect(await screen.findByText("You can't inspect this parcel")).toBeTruthy();
    expect(screen.queryByText('Package seal condition')).toBeNull();
  });
});

describe('custody incident (PA10)', () => {
  it('leads the note with the reason and sends it against the parcel the code names', async () => {
    const p = platform([
      ...parcelRoutes(HELD),
      on('POST', /\/exceptions$/, () =>
        json({ parcelId: HELD.id, status: 'EXCEPTION', hubId: HUB_A, replayed: false, caseId: id(778) }),
      ),
    ]);
    client = p.client;
    const { container } = renderFrame(client, <IncidentScreen />, { title: 'Report an incident' });
    await screen.findByText('What happened?');
    fireEvent.click(screen.getByLabelText('Parcel appears damaged'));
    fireEvent.change(screen.getByLabelText('Trade code'), { target: { value: 'kmt-88304' } });
    await takePhoto('Photo for the incident');
    fireEvent.change(screen.getByLabelText('Note (optional)'), { target: { value: 'corner crushed' } });
    await expectNoAxeViolations(container);
    fireEvent.click(screen.getByRole('button', { name: 'Create TrustOps incident' }));

    expect(await screen.findByText('Incident created')).toBeTruthy();
    const write = p.writes.find((w) => w.path.endsWith('/exceptions'));
    expect(write?.path).toContain(HELD.id);
    expect(write?.body).toEqual({ note: 'Parcel appears damaged: corner crushed', photoFileId: PHOTO });
    expect(screen.getByText(id(778))).toBeTruthy();
  });

  it('prefills the code and reason from a parcel and from a refused handover', async () => {
    client = platform(parcelRoutes(HELD)).client;
    renderFrame(client, <IncidentScreen parcelId={HELD.id} reason="PIN_WRONG" />);
    await waitFor(() => {
      expect(screen.getByLabelText<HTMLInputElement>('Trade code').value).toBe('KMT-88304');
    });
    expect(screen.getByLabelText<HTMLInputElement>('Recipient says PIN is wrong').checked).toBe(true);
  });

  it('refuses a trade code that is not at the hub, and sends nothing', async () => {
    const p = platform(parcelRoutes(HELD));
    client = p.client;
    renderFrame(client, <IncidentScreen />);
    await screen.findByText('What happened?');
    fireEvent.change(screen.getByLabelText('Trade code'), { target: { value: 'KMT-00000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create TrustOps incident' }));
    expect(await screen.findByText("That trade code isn't at your hub")).toBeTruthy();
    expect(p.writes).toHaveLength(0);
  });

  it('lets an agent with only can_receive report, and one with no custody flag not', async () => {
    client = platform(parcelRoutes(HELD), ME, [
      assignment(HUB_A, 'Jibowu Park Hub', 'H-JIB-004', { canInspect: false, canRelease: false }),
    ]).client;
    renderFrame(client, <IncidentScreen />);
    expect(await screen.findByText('What happened?')).toBeTruthy();
    cleanup();
    client = platform(parcelRoutes(HELD), ME, [
      assignment(HUB_A, 'Jibowu Park Hub', 'H-JIB-004', {
        canReceive: false,
        canInspect: false,
        canRelease: false,
      }),
    ]).client;
    renderFrame(client, <IncidentScreen />);
    expect(await screen.findByText("You can't report an incident at this hub")).toBeTruthy();
  });

  it('composes a note within the server limit', () => {
    expect(composeNote('OTHER', '  ')).toBe('Other custody issue');
    expect(composeNote('OTHER', 'x'.repeat(900)).length).toBe(500);
  });
});

describe('the parcel screen', () => {
  it('shows PIN state in words, never digits, and the actions the flags allow', async () => {
    client = platform(parcelRoutes(HELD)).client;
    const { container } = renderFrame(client, <ParcelScreen id={HELD.id} />, { title: 'Parcel' });
    expect(await screen.findByText('KMT-88304')).toBeTruthy();
    expect(screen.getByText('Waiting, 3 attempts left')).toBeTruthy();
    expect(screen.getByText('Arrival logged')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Inspect this parcel' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Report an incident' }).getAttribute('href')).toBe(
      `/incident?parcel=${HELD.id}`,
    );
    expect(container.textContent).not.toMatch(/PIN\s*:?\s*\d{4}/);
    await expectNoAxeViolations(container);
  });

  it('hides Inspect from an agent without can_inspect', async () => {
    client = platform(parcelRoutes(HELD), ME, [
      assignment(HUB_A, 'Jibowu Park Hub', 'H-JIB-004', { canInspect: false }),
    ]).client;
    renderFrame(client, <ParcelScreen id={HELD.id} />);
    await screen.findByText('KMT-88304');
    expect(screen.queryByRole('link', { name: 'Inspect this parcel' })).toBeNull();
  });

  it('says it could not load a parcel the agent cannot see', async () => {
    client = platform([
      on('GET', new RegExp(`/park/agent/parcels/${HELD.id}$`), () => problem(404, 'NOT_FOUND', 'Not found')),
    ]).client;
    renderFrame(client, <ParcelScreen id={HELD.id} />);
    expect(await screen.findByText("We couldn't load this parcel")).toBeTruthy();
  });
});
