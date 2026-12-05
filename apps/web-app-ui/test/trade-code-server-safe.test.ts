// `/trades/<code>` and `/trades/<code>/review` are SERVER components that call `typedCode` on the
// path segment before handing it to the client screen.
//
// Both answered 500 in a real browser, signed in, against the real API: a server component may
// RENDER a component exported from a `'use client'` module, but it may not CALL a function exported
// from one. Next throws at request time — "Attempted to call typedCode() from the server but
// typedCode is on the client" — and nothing catches it earlier, because every existing test renders
// the screen rather than the page, where the import is legal.
//
// So this guard is about the import, which is the thing that was wrong. It fails if `typedCode`
// moves back into a client module, or if either page starts importing it from one again.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const app = join(import.meta.dirname, '..');

const read = (path: string): Promise<string> => readFile(join(app, path), 'utf8');

const isClientModule = (source: string): boolean =>
  /^\s*(['"])use client\1/.test(source.replace(/^(\s*\/\/.*\n|\s*\/\*[\s\S]*?\*\/\n)*/, ''));

const PAGES = ['app/(app)/trades/[code]/page.tsx', 'app/(app)/trades/[code]/review/page.tsx'] as const;

describe('the trade-code pages', () => {
  it('reads the path segment with a helper that is not in a client module', async () => {
    const helper = await read('src/trade/tradeCode.ts');

    expect(isClientModule(helper)).toBe(false);
    expect(helper).toContain('export const typedCode');
  });

  it.each(PAGES)('%s calls typedCode from the server-safe module, not from the screen', async (page) => {
    const source = await read(page);

    // It is a server component: no directive of its own.
    expect(isClientModule(source)).toBe(false);
    // And it calls the helper, so the import below is a value import and not a type one.
    expect(source).toContain('typedCode(code)');

    const importOfTypedCode = /import\s*\{[^}]*\btypedCode\b[^}]*\}\s*from\s*'([^']+)'/.exec(source);
    const from = importOfTypedCode?.[1];
    expect(from, 'the page must import typedCode').toBeDefined();
    expect(from).toMatch(/\/tradeCode$/);

    // The decisive assertion: whatever module it came from must not be a client module. Written
    // against the resolved file rather than against the specifier, so renaming the module cannot
    // quietly satisfy it.
    const resolved = (from ?? '').replace(/^(\.\.\/)+/, '');
    expect(isClientModule(await read(`${resolved}.ts`))).toBe(false);
  });

  it('keeps a malformed escape as it arrived, so it fails as “not a Trade Code”', async () => {
    const { typedCode } = await import('../src/trade/tradeCode.js');

    expect(typedCode('KMT-3488965-NG')).toBe('KMT-3488965-NG');
    expect(typedCode('KMT%2D349')).toBe('KMT-349');
    expect(typedCode('%E0%A4%A')).toBe('%E0%A4%A');
  });
});
