// @vitest-environment jsdom
// F-016 (I4): block or report someone from their profile, with no Trade between you.
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReportOrBlock } from '../src/passport/ReportOrBlock';
import { expectNoAxeViolations } from './axe';
import { passport } from './support/passport';
import { answerWith, callsTo, id, renderWithApi, type CallFn } from './support/trade';
import { problem } from './support/account';

const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));
beforeEach(() => {
  api.call.mockReset();
});
afterEach(cleanup);

const serve = (given: Record<string, unknown> = {}) =>
  answerWith(api.call, {
    'GET /passports/:slug': passport(),
    'GET /passports/:slug/relationship': { blocked: false },
    'PUT /passports/:slug/block': { blocked: true },
    'DELETE /passports/:slug/block': { blocked: false },
    'POST /passports/:slug/report': { reportId: id(900) },
    ...given,
  });

describe('Report or Block (I4)', () => {
  it('says no Trade is needed, offers the four choices and starts on Block', async () => {
    serve();
    const { container } = renderWithApi(api.call, <ReportOrBlock slug="techedge-ng" />);
    expect(await screen.findByText(/doesn’t need an active Trade/)).toBeDefined();
    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(4);
    expect((radios[0] as HTMLInputElement).checked).toBe(true);
    // Details belong to a report, not to a block
    expect(screen.queryByLabelText('Details (optional)')).toBeNull();
    await expectNoAxeViolations(container, ['heading-order']);
  });

  it('blocks, and says what that means', async () => {
    serve();
    renderWithApi(api.call, <ReportOrBlock slug="techedge-ng" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Submit' }));
    expect(await screen.findByText('TechEdge NG is blocked')).toBeDefined();
    expect(callsTo(api.call, 'PUT', '/passports/:slug/block')).toHaveLength(1);
    expect(callsTo(api.call, 'POST', '/passports/:slug/report')).toHaveLength(0);
  });

  it('reports with the chosen reason and the details, and nothing is sent before Submit', async () => {
    serve();
    renderWithApi(api.call, <ReportOrBlock slug="techedge-ng" />);
    fireEvent.click(await screen.findByRole('radio', { name: /impersonating another business/ }));
    fireEvent.change(screen.getByLabelText('Details (optional)'), {
      target: { value: 'Copies another shop' },
    });
    expect(callsTo(api.call, 'POST', '/passports/:slug/report')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    expect(await screen.findByText('Report sent to TrustOps')).toBeDefined();
    expect(callsTo(api.call, 'POST', '/passports/:slug/report')[0]?.body).toEqual({
      reason: 'IMPERSONATION',
      details: 'Copies another shop',
    });
    expect(callsTo(api.call, 'PUT', '/passports/:slug/block')).toHaveLength(0);
  });

  it('leaves details out of the report when none were typed', async () => {
    serve();
    renderWithApi(api.call, <ReportOrBlock slug="techedge-ng" />);
    fireEvent.click(await screen.findByRole('radio', { name: /something else/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    await screen.findByText('Report sent to TrustOps');
    expect(callsTo(api.call, 'POST', '/passports/:slug/report')[0]?.body).toEqual({ reason: 'OTHER' });
  });

  it('offers to undo a block already made, and does not offer to block again', async () => {
    serve({ 'GET /passports/:slug/relationship': { blocked: true } });
    renderWithApi(api.call, <ReportOrBlock slug="techedge-ng" />);
    expect(await screen.findByText(/You’ve blocked TechEdge NG/)).toBeDefined();
    expect(screen.getAllByRole('radio')).toHaveLength(3);
    // Something is selected, so Submit is not left disabled with nothing chosen
    expect(screen.getByRole<HTMLInputElement>('radio', { name: /impersonating/ }).checked).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Submit' }).disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Unblock' }));
    expect(await screen.findByText('TechEdge NG is unblocked')).toBeDefined();
    expect(callsTo(api.call, 'DELETE', '/passports/:slug/block')).toHaveLength(1);
  });

  it('keeps the form and says so when the send fails', async () => {
    serve({ 'PUT /passports/:slug/block': new Error('down') });
    renderWithApi(api.call, <ReportOrBlock slug="techedge-ng" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Submit' }));
    expect(await screen.findByRole('alert')).toBeDefined();
    await waitFor(() => {
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Submit' }).disabled).toBe(false);
    });
  });

  it('says so when the person is not there', async () => {
    serve({ 'GET /passports/:slug': problem('NOT_FOUND', 404) });
    renderWithApi(api.call, <ReportOrBlock slug="nobody" />);
    expect(await screen.findByText('There’s no Trust Passport here')).toBeDefined();
  });
});
