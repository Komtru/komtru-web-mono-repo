// @vitest-environment jsdom
// TO-PA6: registering a Park hub from the console.
//
// Before this screen the console could only review an application somebody else had started, so the
// three `/admin/park/registrations` routes had no caller and a hub could not be onboarded from here
// at all. What these tests hold is the shape of that: who may see it, that it asks the platform for
// the agent rather than taking a typed id, and that registering is not approving.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RegisterParkHub } from '../src/park/RegisterHub';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }));

const AGENT = {
  id: '0190b0a0-0000-7000-8000-00000000a001',
  publicId: 'KMT-U-QHQ5AM',
  username: 'tundep',
  status: 'ACTIVE',
  verificationLevel: 'IDENTITY_VERIFIED',
};
const STATE = { id: '0190b0a0-0000-7000-8000-00000000b001', name: 'Plateau' };
const CITY = { id: '0190b0a0-0000-7000-8000-00000000c001', name: 'Jos' };

const state = vi.hoisted(() => ({
  permissions: [] as string[],
  calls: [] as { path: string; body?: unknown; query?: Record<string, unknown> }[],
  agents: [] as unknown[],
  registerFails: undefined as number | undefined,
}));

vi.mock('@komtru/app-kit/react', () => ({
  useApiClient: () => ({
    call: (
      endpoint: { path: string; method: string },
      input?: { body?: unknown; query?: Record<string, unknown> },
    ) => {
      state.calls.push({ path: endpoint.path, body: input?.body, query: input?.query });
      if (endpoint.path === '/admin/me') {
        return Promise.resolve({
          user: { id: 'u1', publicId: 'U1', displayName: 'Amina', username: null },
          roles: [],
          permissions: state.permissions,
        });
      }
      if (endpoint.path === '/admin/users') {
        return Promise.resolve({ items: state.agents, page: 1, limit: 10, total: 1, hasMore: false });
      }
      if (endpoint.path === '/geo/states') {
        return Promise.resolve({ items: [STATE], nextCursor: null, hasMore: false });
      }
      if (endpoint.path === '/geo/states/:stateId/cities') {
        return Promise.resolve({ items: [CITY], nextCursor: null, hasMore: false });
      }
      if (endpoint.path === '/admin/park/registrations') {
        return Promise.resolve({ id: '0190b0a0-0000-7000-8000-00000000d001', status: 'DRAFT' });
      }
      if (endpoint.path === '/admin/park/registrations/:id/submit') {
        return Promise.resolve({ id: '0190b0a0-0000-7000-8000-00000000d001', status: 'SUBMITTED' });
      }
      return Promise.resolve({});
    },
  }),
}));

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RegisterParkHub />
    </QueryClientProvider>,
  );

beforeEach(() => {
  state.permissions = ['park.view', 'park.manage', 'user.search'];
  state.calls = [];
  state.agents = [AGENT];
});
afterEach(cleanup);

/** Fills the seven required fields, having already chosen the agent. */
const fillTerminal = async () => {
  fireEvent.change(screen.getByLabelText(/Motor park or operator/), {
    target: { value: 'God is Good Motors' },
  });
  fireEvent.change(screen.getByLabelText(/Terminal or branch name/), { target: { value: 'Jos Terminal' } });
  fireEvent.change(screen.getByLabelText(/^Address/), { target: { value: '12 Murtala Mohammed Way' } });
  fireEvent.change(screen.getByLabelText(/Full name, as on the ID/), { target: { value: 'Tunde Peters' } });
  fireEvent.change(screen.getByLabelText(/Phone number/), { target: { value: '08031234567' } });
  // A `<select>` ignores a value with no matching option, so each list has to have ARRIVED before
  // it is set. Waiting for the element alone passes while the options are still "Loading…".
  const stateSelect = await screen.findByLabelText<HTMLSelectElement>('State');
  await waitFor(() => {
    expect([...stateSelect.options].map((option) => option.value)).toContain(STATE.id);
  });
  fireEvent.change(stateSelect, { target: { value: STATE.id } });

  const citySelect = await screen.findByLabelText<HTMLSelectElement>(/^City/);
  await waitFor(() => {
    expect([...citySelect.options].map((option) => option.value)).toContain(CITY.id);
  });
  fireEvent.change(citySelect, { target: { value: CITY.id } });
};

const chooseAgent = async () => {
  fireEvent.change(await screen.findByLabelText(/Handle or Komtru reference/), {
    target: { value: 'KMT-U-QHQ5AM' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Find the account' }));
  fireEvent.click(await screen.findByRole('button', { name: /KMT-U-QHQ5AM/ }));
};

describe('who may register a hub', () => {
  it('is behind park.manage, because registering is a write', async () => {
    state.permissions = ['park.view'];
    show();
    expect(await screen.findByText('Registering a hub is not part of your role')).toBeTruthy();
    expect(screen.queryByLabelText(/Handle or Komtru reference/)).toBeNull();
  });

  it('draws the form for a role that holds it', async () => {
    show();
    expect(await screen.findByText('Whose hub is this?')).toBeTruthy();
    // And says plainly what it does and does not do, so nobody reads it as activating a hub.
    expect(
      screen.getByText(/A hub exists, ACTIVE and OPEN, only when an application is approved/),
    ).toBeTruthy();
    expect(screen.getByText(/cannot decide it/)).toBeTruthy();
  });
});

describe('choosing the agent', () => {
  it('asks the platform rather than taking a typed id, and never searches by email', async () => {
    show();
    // A reference, not an address: the field says so, because the platform matches nothing else.
    // Asserted before the choice, which replaces the search with the account that was picked.
    expect(await screen.findByText(/does not search by email or name/)).toBeTruthy();
    await chooseAgent();
    const searches = state.calls.filter((call) => call.path === '/admin/users');
    expect(searches.length).toBeGreaterThan(0);
    // The platform answers 400 to a search with no reason, so the picker has to send one.
    for (const search of searches)
      expect(
        (typeof search.query?.['reason'] === 'string' ? search.query['reason'] : '').trim().length,
      ).toBeGreaterThan(0);
    expect(screen.getByText(/KMT-U-QHQ5AM/)).toBeTruthy();
  });

  it('warns when the account is not identity verified, without blocking the registration', async () => {
    state.agents = [{ ...AGENT, verificationLevel: 'CONTACT_VERIFIED' }];
    show();
    await chooseAgent();
    expect(await screen.findByText(/cannot be approved until they have/)).toBeTruthy();
    // Still registerable: the identity check is resolved at approval, not here.
    await fillTerminal();
    await waitFor(() => {
      expect(
        screen.getByRole<HTMLButtonElement>('button', { name: 'Register the application' }).disabled,
      ).toBe(false);
    });
  });
});

describe('registering', () => {
  it('keeps the button shut until the agent and every required field are given', async () => {
    show();
    const button = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Register the application' });
    await screen.findByText('Whose hub is this?');
    expect(button().disabled).toBe(true);
    await chooseAgent();
    expect(button().disabled).toBe(true);
    await fillTerminal();
    await waitFor(() => {
      expect(button().disabled).toBe(false);
    });
  });

  it('sends the agent and the terminal, and says it is a draft that somebody else must review', async () => {
    show();
    await chooseAgent();
    await fillTerminal();
    await waitFor(() => {
      expect(
        screen.getByRole<HTMLButtonElement>('button', { name: 'Register the application' }).disabled,
      ).toBe(false);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Register the application' }));

    expect(await screen.findByText('Registered as a draft')).toBeTruthy();
    const sent = state.calls.find((call) => call.path === '/admin/park/registrations');
    expect(sent?.body).toMatchObject({
      agentUserId: AGENT.id,
      operatorName: 'God is Good Motors',
      branchName: 'Jos Terminal',
      stateId: STATE.id,
      cityId: CITY.id,
      applicantFullName: 'Tunde Peters',
    });
    // Registering is not approving, and the screen has to say so rather than implying a hub exists.
    expect(screen.getByText(/somebody else to review/)).toBeTruthy();
  });

  it('submits separately, and nothing here activates a hub', async () => {
    show();
    await chooseAgent();
    await fillTerminal();
    await waitFor(() => {
      expect(
        screen.getByRole<HTMLButtonElement>('button', { name: 'Register the application' }).disabled,
      ).toBe(false);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Register the application' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Submit for review' }));
    expect(await screen.findByText('Sent for review')).toBeTruthy();
    expect(state.calls.some((call) => call.path === '/admin/park/registrations/:id/submit')).toBe(true);
    // No approval route is reachable from this screen at all.
    expect(state.calls.some((call) => call.path.includes('/approve'))).toBe(false);
  });

  it('carries no bank or payout field: hubs are never paid through Komtru (C23)', async () => {
    const { container } = show();
    await screen.findByText('Whose hub is this?');
    const text = container.textContent ?? '';
    for (const word of ['Bank', 'Account number', 'Payout', 'Settlement']) {
      expect(text).not.toContain(word);
    }
  });
});
