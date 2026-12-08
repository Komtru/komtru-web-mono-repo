// T-094: the cash handling fee as Park shows it, and the promise that Park never does anything else with it (C23).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { getFeeSchedule } from '../../../src/modules/config/index.js';
import { cashHandlingFeeView, formatNaira } from '../../../src/modules/park/services/cashFee.js';

const PARK_SRC = path.resolve(import.meta.dirname, '../../../src/modules/park');

const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? sources(full) : full.endsWith('.ts') ? [full] : [];
  });

describe('the cash handling fee view', () => {
  it('is the range in the fee file, and says it is paid in cash to the agent and not through Komtru', () => {
    const view = cashHandlingFeeView();
    const live = getFeeSchedule().parkCashHandlingFee;
    expect(view.minMinor).toBe(live.minMinor.toString());
    expect(view.maxMinor).toBe(live.maxMinor.toString());
    expect(view.currency).toBe('NGN');
    expect(view.paidTo).toBe('AGENT_IN_CASH');
    expect(view.throughKomtru).toBe(false);
    expect(view.notice).toMatch(/in cash to the agent at pickup/i);
    expect(view.notice).toMatch(/not through Komtru/i);
  });

  it('writes the range in naira from the file, never from a literal', () => {
    const live = getFeeSchedule().parkCashHandlingFee;
    const view = cashHandlingFeeView();
    expect(view.rangeLabel).toBe(`${formatNaira(live.minMinor)} to ${formatNaira(live.maxMinor)}`);
    expect(formatNaira(30000n)).toBe('₦300');
    expect(formatNaira(150050n)).toBe('₦1,500.50');
  });
});

describe('C23: Park only ever displays the fee', () => {
  const READERS = ['services/cashFee.ts'];
  // The only files allowed to import the one reader: the read models and the notice that quote it.
  const DISPLAY = [
    'http/fees.controller.ts',
    'services/parcel.service.ts',
    'services/arrivalNotice.ts',
    'services/cashFee.ts',
  ];

  it('has exactly one file that reads the fee schedule', () => {
    const readers = sources(PARK_SRC)
      .filter((file) =>
        /snapshotParkCashFee|getFeeSchedule|parkCashHandlingFee|park_cash_handling_fee/.test(
          readFileSync(file, 'utf8'),
        ),
      )
      .map((file) => path.relative(PARK_SRC, file));
    expect(readers).toEqual(READERS);
  });

  it('lets only the display files import it, never custody, PIN, trade-link or the ledger path', () => {
    const importers = sources(PARK_SRC)
      .filter((file) => /from '[^']*cashFee\.js'/.test(readFileSync(file, 'utf8')))
      .map((file) => path.relative(PARK_SRC, file))
      .sort();
    expect(importers).toEqual([
      'http/fees.controller.ts',
      'services/arrivalNotice.ts',
      'services/parcel.service.ts',
    ]);
    for (const importer of importers) expect(DISPLAY).toContain(importer);
  });

  it('never imports the ledger', () => {
    const offenders = sources(PARK_SRC).filter((file) =>
      /from '[^']*\/ledger\/|from '[^']*ledger\/index/.test(readFileSync(file, 'utf8')),
    );
    expect(offenders).toEqual([]);
  });
});
