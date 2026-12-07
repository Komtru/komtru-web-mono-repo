// @vitest-environment jsdom
// The workspace's loading state is drawn in the workspace's own columns (F-070).
//
// The jump a skeleton exists to prevent has a subtler form than "narrow column snaps wide": a
// skeleton with the RIGHT outer width but the WRONG internal divisions. Measured at 1280px before
// this was fixed, `/trade/:id` promised two columns divided at 772px and then delivered three
// divided at 464 and 936. So what these pin is not that the skeleton is wide — it is that the
// skeleton and the content get their columns from the same place and cannot drift.
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { WorkspaceSkeleton, workspaceGrid } from '../src/trade/workspace/layout';

afterEach(cleanup);

describe('the workspace while its trade is being read', () => {
  it('draws the three desktop columns the trade will arrive in', () => {
    const { container } = render(<WorkspaceSkeleton viewport="desktop" />);
    const grid = container.firstElementChild;

    expect(grid?.className).toContain('grid-cols-[260px_minmax(0,1fr)_300px]');
    expect(grid?.children).toHaveLength(3);
  });

  it('drops to the tablet’s two columns, matching what a tablet loads into', () => {
    const { container } = render(<WorkspaceSkeleton viewport="tablet" />);
    const grid = container.firstElementChild;

    expect(grid?.className).toContain('grid-cols-[240px_minmax(0,1fr)]');
    expect(grid?.children).toHaveLength(2);
  });

  it('is one phone column, with neither the trade list nor the proof rail', () => {
    const { container } = render(<WorkspaceSkeleton viewport="mobile" />);
    const grid = container.firstElementChild;

    expect(grid?.className).toContain('max-w-[480px]');
    expect(grid?.className).not.toContain('grid');
    expect(grid?.children).toHaveLength(1);
  });

  it('takes its columns from the same definition the loaded workspace uses', () => {
    const { container } = render(<WorkspaceSkeleton viewport="desktop" />);

    expect(container.firstElementChild?.className).toBe(workspaceGrid('desktop'));
  });

  it('names the wait once, for the whole screen', () => {
    const { container } = render(<WorkspaceSkeleton viewport="desktop" />);
    const status = container.querySelectorAll('[role="status"]');

    expect(status).toHaveLength(1);
    expect(status[0]?.getAttribute('aria-label')).toBe('Loading the trade');
  });
});
