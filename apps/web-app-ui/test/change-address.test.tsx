// @vitest-environment jsdom
// F-031 (SP-M22): nothing on the platform changes a delivery address after funding, so the screen says so.
import { cleanup, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChangeAddress } from '../src/trade/lifecycle/ChangeAddress';
import { expectNoAxeViolations } from './axe';
import { SHELL_RULES, answerWith, id, renderWithApi, workspaceTrade, type CallFn } from './support/workspace';

const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));
beforeEach(() => {
  api.call.mockReset();
});
afterEach(cleanup);

describe('Change delivery address (SP-M22)', () => {
  it('says the address can’t be changed from the app, offers no form, and leads back to the trade', async () => {
    answerWith(api.call, { 'GET /trades/:id': workspaceTrade('FUNDED', 'BUYER') });
    const { container } = renderWithApi(api.call, <ChangeAddress id={id(1)} />);
    expect(await screen.findByText('Changing the address isn’t available yet')).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.getAllByRole('link', { name: 'Back to the trade' })[0]?.getAttribute('href')).toBe(
      `/trade/${id(1)}`,
    );
    await expectNoAxeViolations(container, SHELL_RULES);
  });
});
