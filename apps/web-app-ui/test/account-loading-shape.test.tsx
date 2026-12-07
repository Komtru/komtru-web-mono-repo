// @vitest-environment jsdom
// An account section's loading state is the shape of the section, not a phone column (F-070).
//
// `AccountPage` flows its groups into two balanced columns from tablet up. Until this pin, a screen
// waiting on its data drew a 480px `LoadingScreen` into that flow, so the load went narrow column →
// two wide columns: the jump a skeleton exists to prevent. The fix had to live in `AccountPage`
// itself, because the column flow does — so what these prove is that the page owns the shape and
// the call site never has to know about `columns-2`.
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { AccountPage } from '../src/account/AccountPage';

afterEach(cleanup);

describe('an account section while its data is on the way', () => {
  it('names the wait once, rather than announcing every shimmering line', () => {
    render(<AccountPage header={<h1>Your handle</h1>} loading="Loading your account" />);

    expect(screen.getByRole('status', { name: 'Loading your account' }).getAttribute('aria-busy')).toBe(
      'true',
    );
  });

  it('keeps the header, so the page does not arrive a second time', () => {
    render(<AccountPage header={<h1>Your handle</h1>} loading="Loading your account" />);

    expect(screen.getByRole('heading', { name: 'Your handle' })).toBeTruthy();
  });

  it('draws the skeleton as items of the column flow, so it balances as the real groups will', () => {
    const { container } = render(
      <AccountPage header={<h1>Your handle</h1>} loading="Loading your account" />,
    );

    // The flow is the element that becomes two columns; the skeleton groups are its own children,
    // not one wrapper spanning it. That is what lets the browser balance them like real groups.
    const flow = container.querySelector('.md\\:columns-2');
    expect(flow).not.toBeNull();
    const groups = [...(flow?.children ?? [])].filter((child) => !child.classList.contains('sr-only'));
    expect(groups).toHaveLength(2);
    for (const group of groups) {
      expect(group.querySelectorAll('[aria-hidden="true"]').length).toBeGreaterThan(0);
    }
  });

  it('promises no rail: an account section has none, at any width', () => {
    const { container } = render(
      <AccountPage header={<h1>Your handle</h1>} loading="Loading your account" />,
    );

    // `LoadingScreen`'s `split` shape draws a hairline panel. This page never arrives as one.
    expect(container.querySelector('.md\\:border-border-hairline')).toBeNull();
  });

  it('shows the section itself once there is something to show', () => {
    render(
      <AccountPage header={<h1>Your handle</h1>}>
        <section aria-label="Your handle">@ada</section>
      </AccountPage>,
    );

    expect(screen.queryByRole('status')).toBeNull();
    expect(within(screen.getByLabelText('Your handle')).getByText('@ada')).toBeTruthy();
  });
});
