// @vitest-environment jsdom
// F-031 (SP-M20): scan a Trade Code. The camera reads a code and opens it through the same lookup as a typed one;
// with no camera, or no permission, the screen says so and the code can be typed. Recent trades come from `GET /trades`.
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScanTradeCode, codeFromScan } from '../src/trade/lifecycle/ScanTradeCode';
import { expectNoAxeViolations } from './axe';
import { SHELL_RULES, answerWith, id, listItem, renderWithApi, type CallFn } from './support/trade';

const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));
const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: nav.push, replace: nav.push }) }));

beforeEach(() => {
  api.call.mockReset();
  nav.push.mockReset();
});
afterEach(cleanup);

describe('codeFromScan', () => {
  it('reads a bare code, a shared link and a lower-case code, and nothing else', () => {
    expect(codeFromScan('KMT-7398512-NG')).toBe('KMT-7398512-NG');
    expect(codeFromScan('https://app.komtru.com/trades/KMT-7398512-NG')).toBe('KMT-7398512-NG');
    expect(codeFromScan(' kmt-7398512 ')).toBe('KMT-7398512-NG');
    expect(codeFromScan('https://example.com/pay?to=someone')).toBeUndefined();
    expect(codeFromScan('')).toBeUndefined();
  });
});

describe('Scan a Trade Code (SP-M20): a camera but no code reader', () => {
  it('never switches the camera on, and says the browser can’t read codes', async () => {
    const getUserMedia = vi.fn(() => Promise.reject(new Error('should not be asked')));
    vi.stubGlobal('navigator', { ...navigator, mediaDevices: { getUserMedia } });
    answerWith(api.call, { 'GET /trades': { items: [], nextCursor: null } });
    renderWithApi(api.call, <ScanTradeCode />);
    expect(await screen.findByText(/can’t scan on this device/)).toBeTruthy();
    expect(getUserMedia).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe('Scan a Trade Code (SP-M20)', () => {
  it('says plainly when this device cannot scan, and lets the code be typed and opened', async () => {
    answerWith(api.call, { 'GET /trades': { items: [], nextCursor: null } });
    const { container } = renderWithApi(api.call, <ScanTradeCode />);
    expect(await screen.findByRole('heading', { name: 'Scan' })).toBeTruthy();
    expect(screen.getByText(/can’t scan on this device/)).toBeTruthy();
    const box = screen.getByLabelText('Trade Code');
    fireEvent.change(box, { target: { value: 'not a code' } });
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(screen.getByText(/isn’t a Trade Code/)).toBeTruthy();
    expect(nav.push).not.toHaveBeenCalled();
    fireEvent.change(box, { target: { value: 'kmt-7398512' } });
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(nav.push).toHaveBeenCalledWith('/trades/KMT-7398512-NG');
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('lists recent trades to open again', async () => {
    answerWith(api.call, {
      'GET /trades': {
        items: [listItem(1, { attention: null }), listItem(2, { attention: null })],
        nextCursor: null,
      },
    });
    renderWithApi(api.call, <ScanTradeCode />);
    const link = await screen.findByRole('link', { name: /KMT-9000100-NG/ });
    expect(link.getAttribute('href')).toBe(`/trade/${id(1)}`);
  });
});
