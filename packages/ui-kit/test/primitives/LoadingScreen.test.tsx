// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LoadingScreen, SPLIT_COLUMNS } from '../../src/index.js';

/**
 * A skeleton is a promise about layout. These tests are about whether it keeps that promise at a
 * width, not about the shimmer — the shimmer is `Skeleton`'s and is `aria-hidden` either way.
 */
describe('LoadingScreen', () => {
  const box = (label: string): HTMLElement => screen.getByRole('status', { name: label });

  it('names the wait, so a screen reader hears one message rather than empty boxes', () => {
    render(<LoadingScreen label="Loading the case" />);
    expect(box('Loading the case').getAttribute('aria-busy')).toBe('true');
  });

  it('is a centred phone column by default, which is what a flow screen loads into', () => {
    const { container } = render(<LoadingScreen label="Loading" />);
    expect(container.querySelector('.max-w-\\[480px\\]')).not.toBeNull();
  });

  it('defers to the frame when the frame has already measured the content area', () => {
    // The bug this closes: `ScreenColumn` clamped every loading state to 480px FROM THE INSIDE,
    // so a screen with a desktop layout loaded narrow and then jumped to full width.
    const { container } = render(<LoadingScreen label="Loading" shape="wide" />);
    expect(container.querySelector('.max-w-\\[480px\\]')).toBeNull();
  });

  it('draws a rail beside the content when that is the shape that is coming', () => {
    const { container } = render(<LoadingScreen label="Loading" shape="split" />);
    expect(container.querySelector('.max-w-\\[480px\\]')).toBeNull();
    // The rail stands in for a `RailBlock`, which is a hairline panel from `md` up.
    expect(container.querySelector('.md\\:border-border-hairline')).not.toBeNull();
  });

  it('predicts the layout with the SAME grid the frame lays the content out with', () => {
    // One string, two users. If the skeleton wrote its own template it could drift from the
    // frame's, and then every load would end in a jump — the exact thing it exists to prevent.
    const { container } = render(<LoadingScreen label="Loading" shape="split" />);
    const grid = [...container.querySelectorAll('div')].find((el) =>
      SPLIT_COLUMNS.split(' ').every((cls) => el.classList.contains(cls)),
    );
    expect(grid).toBeDefined();
  });
});
