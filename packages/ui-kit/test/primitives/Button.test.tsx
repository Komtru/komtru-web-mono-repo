// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Button, StickyFooter } from '../../src/index.js';
import { expectFocusRing } from './setup.js';

describe('Button', () => {
  it('is a button, not a submit, unless the caller says otherwise', () => {
    render(<Button>Start a Trade</Button>);
    expect(screen.getByRole('button', { name: 'Start a Trade' })).toHaveProperty('type', 'button');
  });

  it('submits when asked to', () => {
    render(<Button type="submit">Log in</Button>);
    expect(screen.getByRole('button', { name: 'Log in' })).toHaveProperty('type', 'submit');
  });

  it.each(['primary', 'secondary', 'ghost', 'danger'] as const)('renders the %s treatment', (variant) => {
    render(<Button variant={variant}>Continue</Button>);
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDefined();
  });

  describe('asChild', () => {
    it('lends the treatment to a link, so navigation stays a link', () => {
      render(
        <Button variant="secondary" asChild>
          <a href="/trades">Go to Trades</a>
        </Button>,
      );
      const link = screen.getByRole('link', { name: 'Go to Trades' });
      expect(link.tagName).toBe('A');
      expect(screen.queryByRole('button')).toBeNull();
      expect(link.getAttribute('href')).toBe('/trades');
    });

    it('gives the child the same classes the button would have carried', () => {
      const { unmount } = render(<Button variant="secondary">Go to Trades</Button>);
      const asButton = screen.getByRole('button').className;
      unmount();
      render(
        <Button variant="secondary" asChild>
          <a href="/trades">Go to Trades</a>
        </Button>,
      );
      const asLink = screen.getByRole('link').className.split(' ');
      // Every class the button carries, plus what an `<a>` needs to lay out like one.
      for (const name of asButton.split(' ')) expect(asLink).toContain(name);
      expect(asLink).toEqual(expect.arrayContaining(['block', 'text-center']));
    });

    it('leaves a ghost link as inline text, which is what the ghost treatment is', () => {
      render(
        <Button variant="ghost" asChild>
          <a href="/reset-password">Forgot password?</a>
        </Button>,
      );
      expect(screen.getByRole('link').className.split(' ')).not.toContain('block');
    });

    it("keeps the child's own classes as well as the treatment", () => {
      render(
        <Button asChild>
          <a href="/x" className="mt-[4px]">
            Continue
          </a>
        </Button>,
      );
      expect(screen.getByRole('link').className).toContain('mt-[4px]');
    });

    it('hands the child every prop it was given, not just the classes', () => {
      const onClick = vi.fn();
      render(
        <Button asChild onClick={onClick} aria-label="Go to your Trades" data-testid="way-out">
          <a href="/trades">Go to Trades</a>
        </Button>,
      );
      const link = screen.getByRole('link', { name: 'Go to your Trades' });
      expect(link.getAttribute('data-testid')).toBe('way-out');
      fireEvent.click(link);
      expect(onClick).toHaveBeenCalledTimes(1);
    });

    it("runs the child's own handler as well as the one it was lent", () => {
      const order: string[] = [];
      render(
        <Button asChild onClick={() => order.push('button')}>
          <a href="/x" onClick={() => order.push('child')}>
            Continue
          </a>
        </Button>,
      );
      fireEvent.click(screen.getByRole('link'));
      expect(order).toEqual(['child', 'button']);
    });

    it('lets the child win where the two disagree about a plain attribute', () => {
      render(
        <Button asChild id="from-button">
          <a href="/x" id="from-child">
            Continue
          </a>
        </Button>,
      );
      expect(screen.getByRole('link').id).toBe('from-child');
    });

    it('refuses to pretend a link can be disabled', () => {
      // `disabled` is not an attribute an `<a>` has, so the treatment would dim a control that is
      // still perfectly clickable. Which element to render is the caller's decision to get right.
      expect(() =>
        render(
          <Button asChild disabled>
            <a href="/x">Continue</a>
          </Button>,
        ),
      ).toThrow(/disabled/);
    });

    it('refuses anything but a single element, because there is nothing to lend it to', () => {
      const silence = vi.spyOn(console, 'error').mockImplementation(() => {});
      expect(() => render(<Button asChild>plain text</Button>)).toThrow(/asChild/);
      expect(() =>
        render(
          <Button asChild>
            <a href="/a">a</a>
            <a href="/b">b</a>
          </Button>,
        ),
      ).toThrow(/asChild/);
      silence.mockRestore();
    });
  });

  it('takes the reference focus ring from the keyboard', () => {
    render(<Button>Verify &amp; continue</Button>);
    expectFocusRing(screen.getByRole('button'));
  });

  it('refuses the click and says so when disabled', () => {
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        Accept trade request
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Accept trade request' });
    expect(button.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('calls back when it is not disabled', () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Accept</Button>);
    fireEvent.click(screen.getByRole('button'));
    expect(onClick).toHaveBeenCalledOnce();
  });
});

describe('StickyFooter', () => {
  it('keeps its actions in the order the screen gave them', () => {
    render(
      <StickyFooter>
        <Button>Accept trade request</Button>
        <Button variant="secondary">Propose changes instead</Button>
      </StickyFooter>,
    );
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Accept trade request',
      'Propose changes instead',
    ]);
  });

  it('fades the screen out behind it with the reference gradient', () => {
    const { container } = render(<StickyFooter />);
    expect(container.firstElementChild?.className).toContain(
      'bg-[linear-gradient(to_top,var(--surface-primary)_70%,transparent)]',
    );
  });

  describe('width', () => {
    // The reference's `width:100%` is full width of a 390px phone. On a desktop the same rule, in a
    // container with no measure, draws a midnight bar across the window — which is what every screen
    // without a desktop layout was doing. The cap is the reference's own bound, restated.
    it('fills its container up to the reading column, which is the default', () => {
      render(<Button>Start a Trade</Button>);
      const classes = screen.getByRole('button').className.split(' ');
      expect(classes).toContain('w-full');
      expect(classes).toContain('max-w-[480px]');
    });

    it('sizes to its label when asked, for an action that sits beside others', () => {
      render(<Button width="auto">Filter</Button>);
      const classes = screen.getByRole('button').className.split(' ');
      expect(classes).toContain('w-auto');
      expect(classes).not.toContain('max-w-[480px]');
    });

    it('spans an uncapped container when the caller has measured it themselves', () => {
      render(<Button width="full">Confirm</Button>);
      const classes = screen.getByRole('button').className.split(' ');
      expect(classes).toContain('w-full');
      expect(classes).not.toContain('max-w-[480px]');
    });

    it('leaves the ghost treatment alone, because it is inline text in a sentence', () => {
      for (const width of ['column', 'auto', 'full'] as const) {
        const { unmount } = render(
          <Button variant="ghost" width={width}>
            Forgot password?
          </Button>,
        );
        const classes = screen.getByRole('button').className.split(' ');
        expect(classes).not.toContain('w-full');
        expect(classes).not.toContain('w-auto');
        expect(classes).not.toContain('max-w-[480px]');
        unmount();
      }
    });

    it('carries the width to a link, so a navigation action is drawn the same', () => {
      render(
        <Button asChild width="auto">
          <a href="/trades">Go to Trades</a>
        </Button>,
      );
      expect(screen.getByRole('link').className.split(' ')).toContain('w-auto');
    });
  });
});
