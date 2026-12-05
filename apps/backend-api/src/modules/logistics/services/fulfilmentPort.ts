// What the trades module's ship step is allowed to know about logistics (T-087).
//
// The arrow points logistics -> trades: this module reads the trades barrel to move a trade when a
// package ships, so trades cannot import it back. `createModules` builds this port and hands it to
// `createTradesModule`, exactly as it hands over park's. The ship step then lists companies and
// creates a package with no idea which module answered.
import { asc, desc, eq } from 'drizzle-orm';
import type { LogisticsPort } from '../../trades/index.js';
import { logisticsCompanies } from '../infrastructure/postgres/schema/index.js';
import { livePackageForTrade, requestPackage } from './package.service.js';

export const createLogisticsFulfilmentPort = (): LogisticsPort => ({
  /**
   * Every `ENABLED` company, Park's default row first. The ship step's own builder splits Park out
   * and pins it with its coverage reason (design §7.1); this only has to report the rows.
   *
   * A `DISABLED` company is simply not offered, and `requestPackage` re-checks the status inside
   * the transaction anyway — a company switched off between the screen and the tap is refused
   * there rather than silently accepted here.
   */
  enabledCompanies: (tx) =>
    tx
      .select({
        id: logisticsCompanies.id,
        name: logisticsCompanies.name,
        isDefault: logisticsCompanies.isDefault,
      })
      .from(logisticsCompanies)
      .where(eq(logisticsCompanies.status, 'ENABLED'))
      .orderBy(desc(logisticsCompanies.isDefault), asc(logisticsCompanies.name), asc(logisticsCompanies.id)),

  requestPackage: async (tx, input) => {
    const created = await requestPackage(tx, input);
    return { ...created, status: created.status };
  },

  livePackageForTrade,
});
