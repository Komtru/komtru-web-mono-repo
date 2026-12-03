// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { HubScreen } from '../src/hub/HubScreen';
import { expectNoAxeViolations } from './axe';

afterEach(cleanup);

const ME = {
  company: {
    id: '0190b0a0-0000-7000-8000-000000000001',
    name: 'Park',
    status: 'ENABLED' as const,
    isDefault: true,
    createdAt: '2026-11-01T00:00:00.000Z',
  },
  member: { id: '0190b0a0-0000-7000-8000-000000000010', role: 'OPERATOR' as const },
};

describe('HubScreen', () => {
  it('names the company and role and promises nothing it cannot do', async () => {
    const { container } = render(<HubScreen me={ME} />);
    expect(screen.getByText('Park')).toBeTruthy();
    expect(screen.getByText(/signed in as Agent/)).toBeTruthy();
    await expectNoAxeViolations(container);
  });
});
