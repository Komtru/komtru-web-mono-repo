// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ConsoleShell } from '../../src/index.js';
import '../primitives/setup.js';

const ICON = <svg aria-hidden viewBox="0 0 24 24" />;
const NAV = [
  { label: 'Overview', icon: ICON, href: '/ops' },
  { label: 'Dispute Queue', icon: ICON, href: '/ops/disputes' },
  { label: 'Park Agents', icon: ICON, href: '/ops/park-agents', current: true },
];

describe('ConsoleShell', () => {
  it('keeps every destination reachable by name once the labels are hidden', () => {
    // `.ko-dweb-sidebar.collapsed .ko-dweb-item > span:not(:first-child){display:none}` hides every
    // label. A rail of bare glyphs has no accessible name unless the control carries one itself.
    render(<ConsoleShell collapsed nav={NAV} title="All Park Hubs" />);
    for (const item of NAV) {
      const link = screen.getByRole('link', { name: item.label });
      expect(link.getAttribute('title')).toBe(item.label);
    }
  });

  it('is a 68px rail that grows to 228px at lg', () => {
    const { container } = render(<ConsoleShell nav={NAV} title="Park Agents" />);
    const aside = container.querySelector('aside')?.className ?? '';
    expect(aside).toContain('w-[68px]');
    expect(aside).toContain('lg:w-[228px]');
  });

  it('stays a rail at every width when a person collapses it', () => {
    const { container } = render(<ConsoleShell collapsed nav={NAV} title="Park Agents" />);
    const aside = container.querySelector('aside')?.className ?? '';
    expect(aside).toContain('w-[68px]');
    expect(aside).not.toContain('lg:w-[228px]');
  });

  it('hides the labels below lg and shows them again at lg', () => {
    render(<ConsoleShell nav={NAV} title="Park Agents" />);
    const label = screen.getByRole('link', { name: 'Overview' }).lastElementChild;
    expect(label?.className.split(/\s+/)).toContain('hidden');
    expect(label?.className).toContain('lg:inline');
  });

  it('keeps the labels hidden at lg too when collapsed', () => {
    render(<ConsoleShell collapsed nav={NAV} title="Park Agents" />);
    const label = screen.getByRole('link', { name: 'Overview' }).lastElementChild;
    expect(label?.className).not.toContain('lg:inline');
  });

  it('marks one destination current and refuses two', () => {
    const { container } = render(<ConsoleShell nav={NAV} title="Park Agents" />);
    expect(container.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
    const two = NAV.map((item) => ({ ...item, current: true }));
    expect(() => render(<ConsoleShell nav={two} title="Park Agents" />)).toThrow(RangeError);
  });

  it('never lets a hover background beat the current destination’s pill', () => {
    // Tailwind emits `hover:` after the base utilities, so a hover background on the active item
    // would win — the reverse of the reference, where `:hover` is declared before `.active`.
    render(<ConsoleShell nav={NAV} title="Park Agents" />);
    expect(screen.getByRole('link', { name: 'Park Agents' }).className).not.toContain('hover:bg-');
    expect(screen.getByRole('link', { name: 'Overview' }).className).toContain('hover:bg-surface-secondary');
  });

  it('gives the page its one top-level heading', () => {
    render(<ConsoleShell nav={NAV} title="Park Agents" description="Applications and custody." />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Park Agents');
    expect(screen.getByText('Applications and custody.')).toBeDefined();
  });

  it('omits the description line rather than drawing an empty one', () => {
    const { container } = render(<ConsoleShell nav={NAV} title="Park Agents" />);
    expect(container.querySelector('header p')).toBeNull();
  });

  it('puts the screen’s actions in the page head, not in the rail', () => {
    const { container } = render(
      <ConsoleShell nav={NAV} title="Park Agents" actions={<button type="button">+ Register</button>} />,
    );
    expect(container.querySelector('header')?.textContent).toContain('+ Register');
    expect(container.querySelector('aside')?.textContent).not.toContain('+ Register');
  });

  it('draws the hairline only when the rail has a footer under it', () => {
    const { container, rerender } = render(<ConsoleShell nav={NAV} title="Park Agents" />);
    expect(container.querySelector('aside .bg-border-hairline')).toBeNull();
    rerender(<ConsoleShell nav={NAV} title="Park Agents" navFooter={<span>Collapse</span>} />);
    expect(container.querySelector('aside .bg-border-hairline')).not.toBeNull();
  });

  it('defaults to the staff lockup', () => {
    render(<ConsoleShell nav={NAV} title="Park Agents" />);
    expect(screen.getByText('Komtru Ops')).toBeDefined();
  });

  it('puts the screen in a main landmark, beside the rail rather than inside it', () => {
    render(
      <ConsoleShell nav={NAV} title="Park Agents">
        Queue
      </ConsoleShell>,
    );
    const main = screen.getByRole('main');
    expect(main.textContent).toContain('Queue');
    expect(main.querySelector('nav')).toBeNull();
  });

  it('has no gallery frame', () => {
    const { container } = render(<ConsoleShell nav={NAV} title="Park Agents" />);
    expect(container.firstElementChild?.className).toContain('min-h-dvh');
    expect(container.firstElementChild?.className).not.toContain('min-h-[620px]');
  });
});

describe('ConsoleShell navigation', () => {
  it('draws destinations as plain anchors by default', () => {
    render(<ConsoleShell nav={NAV} title="All Park Hubs" />);
    expect(screen.getByRole('link', { name: 'Overview' }).tagName).toBe('A');
  });

  // The console's rail used to be plain anchors with no way out, so every click in the console was
  // a full document load: a new JS context, an empty query cache, and `GET /admin/me` again before
  // the sidebar could be drawn. The shell cannot import `next/link` itself — `next` is an OPTIONAL
  // peer of this package — so the app hands its own link component in.
  it('routes through the link component it is given, so an app can navigate client-side', () => {
    const seen: string[] = [];
    function Link({
      href,
      children,
      ...rest
    }: {
      href: string;
      children: React.ReactNode;
    } & React.AnchorHTMLAttributes<HTMLAnchorElement>): React.JSX.Element {
      seen.push(href);
      return (
        <a data-client-side="yes" href={href} {...rest}>
          {children}
        </a>
      );
    }

    render(<ConsoleShell nav={NAV} title="All Park Hubs" linkAs={Link} />);

    expect(seen).toEqual(['/ops', '/ops/disputes', '/ops/park-agents']);
    const overview = screen.getByRole('link', { name: 'Overview' });
    expect(overview.getAttribute('data-client-side')).toBe('yes');
    // Everything the plain anchor carried still has to arrive: the name, and the current marker.
    expect(overview.getAttribute('title')).toBe('Overview');
    expect(screen.getByRole('link', { name: 'Park Agents' }).getAttribute('aria-current')).toBe('page');
  });

  it('still draws a destination with no href as a button, whatever link component is given', () => {
    const Link = ({ children }: { children: React.ReactNode }): React.JSX.Element => <a>{children}</a>;
    render(
      <ConsoleShell
        nav={[{ label: 'Collapse', icon: ICON, onSelect: () => undefined }]}
        title="x"
        linkAs={Link}
      />,
    );
    expect(screen.getByRole('button', { name: 'Collapse' })).toBeTruthy();
  });
});
