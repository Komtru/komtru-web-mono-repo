// `GET /trades/:id/terms/versions` (O2): every terms version of a trade, not only the one it points at.
//
// The rows have always existed — a counter-proposal adds one rather than editing one (schema/terms.ts) — but
// every read was single-row by `currentTermsVersionId`, so no screen could say what an earlier version
// offered. Two features hit that in turn: F-023's CWT-S02 drew who proposed each version with no amount, and
// F-068's DX-13 could not draw its "Your proposal" column at all. Nothing is written here and no column is
// added; this is the missing read.
//
// Newest first, like the activity feed, so the first page always holds the current version and the one it
// answered, which is the pair a comparison needs.
import type { Paginated, TradeTermsVersion } from '@komtru/shared-types';
import { and, desc, eq, lt } from 'drizzle-orm';
import { ApiError } from '../../../platform/errors.js';
import { cursorPage, type CursorKey } from '../../../platform/http/paginate.js';
import { tradeTermsVersions } from '../infrastructure/postgres/schema/terms.js';
import type { TradeDeps } from './ports.js';
import { loadTrade, requireParty, type TermsRow } from './trade.service.js';

/** The page key: a version number, anchored on the trade it was minted for. */
interface VersionCursor {
  /** The last version number on the previous page. */
  v: number;
  /** The trade it belongs to. A cursor from another trade is a 422, never a page of this one. */
  t: string;
}

const badCursor = (): ApiError =>
  new ApiError(422, 'VALIDATION_FAILED', 'Invalid cursor', 'Use the nextCursor from the previous page');

/** A cursor is only ever one this endpoint minted, for this trade. Anything else is the caller's mistake. */
function readCursor(cursor: CursorKey | undefined, tradeId: string): VersionCursor | undefined {
  if (cursor === undefined) return undefined;
  const { v, t } = cursor;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) throw badCursor();
  if (t !== tradeId) throw badCursor();
  return { v, t };
}

const toVersion = (
  row: TermsRow,
  input: { userId: string; currentId: string | null },
): TradeTermsVersion => ({
  versionId: row.id,
  versionNumber: row.versionNumber,
  proposedByRole: row.proposedByRole,
  // The side is sent, never the user id: a party knows which side the other is, and nothing else is theirs.
  proposedByYou: row.proposedByUserId === input.userId,
  currency: 'NGN',
  itemAmountMinor: row.itemAmountMinor.toString(),
  itemSpec: row.itemSpec as Record<string, unknown>,
  inspectionWindowHours: row.inspectionWindowHours,
  deliveryGraceHours: row.deliveryGraceHours,
  deliveryAddress: row.deliveryAddress,
  shipsFromAddress: row.shipsFromAddress,
  // `supersededAt` alone would call a version of a DRAFT trade current; the trade's own pointer decides.
  current: input.currentId !== null && row.id === input.currentId,
  supersededAt: row.supersededAt?.toISOString() ?? null,
  createdAt: row.createdAt.toISOString(),
});

export async function listTermsVersions(
  deps: Pick<TradeDeps, 'db'>,
  input: { userId: string; tradeId: string; limit: number; cursor?: CursorKey | undefined },
): Promise<Paginated<TradeTermsVersion>> {
  const after = readCursor(input.cursor, input.tradeId);

  return deps.db.transaction(async (tx) => {
    const trade = await loadTrade(tx, input.tradeId);
    // The same door as `GET /trades/:id`: a stranger, a missing trade and a trade the counterparty may not see
    // yet all get the same 404, so this is not an existence oracle for someone holding a uuid.
    requireParty(trade, input.userId);

    const rows = await tx
      .select()
      .from(tradeTermsVersions)
      .where(
        after === undefined
          ? eq(tradeTermsVersions.tradeId, trade.id)
          : and(eq(tradeTermsVersions.tradeId, trade.id), lt(tradeTermsVersions.versionNumber, after.v)),
      )
      .orderBy(desc(tradeTermsVersions.versionNumber))
      .limit(input.limit + 1);

    const page = cursorPage(rows, input.limit, (row) => ({ v: row.versionNumber, t: trade.id }));
    return {
      items: page.items.map((row) =>
        toVersion(row, { userId: input.userId, currentId: trade.currentTermsVersionId }),
      ),
      nextCursor: page.nextCursor,
    };
  });
}
