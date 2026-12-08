// The statement file: one row per handover, the times as the server recorded them. No amount column exists.
import type { ParkHandoverLog } from '@komtru/api-client';

const cell = (value: string): string => (/[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);

export function statementCsv(hubCode: string, items: ParkHandoverLog['items']): string {
  const rows = items.map((item) => [hubCode, item.tradeCode ?? '', item.releasedAt].map(cell).join(','));
  return ['hub,trade_code,handed_over_at', ...rows].join('\n') + '\n';
}
