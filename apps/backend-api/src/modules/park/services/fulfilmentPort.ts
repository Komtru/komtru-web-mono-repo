// Park, as the trades module's ship step is allowed to see it (T-093).
//
// This is the whole of the seam `noParkCoverage` stood in for. It exists because the dependency can
// only point one way: `park` may read the trades barrel, `trades` may not read park's, and the ship
// step still has to ask three questions. `createModules` builds one of these and hands it to
// `createTradesModule`, exactly as it hands over `hasOpenDispute` from the disputes module.
//
// Nothing here decides anything about a trade, and nothing here reads a fee (C23).
import type { Db } from '../../../db/index.js';
import type { AppConfig } from '../../../config/env.js';
import { createEncryption } from '../../../platform/crypto/encryption.js';
import { createHmacHasher } from '../../../platform/crypto/hmac.js';
import type { ParkPort } from '../../trades/index.js';
import type { CoverageCache } from '../infrastructure/redis/coverage-cache.js';
import { NO_COVERAGE_CACHE } from '../infrastructure/redis/coverage-cache.js';
import { serviceableCityIds } from './coverage.service.js';
import { createParcel, handoverForLeg, parcelForTrade } from './parcel.service.js';
import type { PinDeps } from './pin.service.js';

export interface ParkFulfilmentPortOptions {
  db: Db;
  config: AppConfig;
  /** Absent in a process with no Redis: every coverage read then goes to Postgres, which is correct. */
  cache?: CoverageCache;
}

export function createParkFulfilmentPort({
  db,
  config,
  cache = NO_COVERAGE_CACHE,
}: ParkFulfilmentPortOptions): ParkPort {
  if (!config.identity.hmacPepper) {
    // The same refusal the park module makes at start(): a PIN that cannot be checked, or cannot be
    // shown to the party it belongs to, is worse than a ship step that will not start.
    throw new Error('IDENTITY_HMAC_PEPPER is required to build the park fulfilment port');
  }
  const pins: PinDeps = {
    hasher: createHmacHasher(config.identity.hmacPepper),
    encryption: createEncryption(config),
  };
  const coverage = { db, cache };

  return {
    serviceableCityIds: (tx, cityIds) => serviceableCityIds(coverage, tx, cityIds),
    createParcel: (tx, input) => createParcel(tx, pins, input),
    handover: (tx, input) => handoverForLeg(tx, pins, input),
    parcelForTrade: (tx, tradeId) => parcelForTrade(tx, tradeId),
  };
}
