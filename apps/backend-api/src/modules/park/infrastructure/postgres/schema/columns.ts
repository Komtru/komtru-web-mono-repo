// The park schema (T-090): hubs and their applications, the agents assigned to them, and the custody of
// parcels. Soft references across a module boundary (users, files, geo, trades, cases, logistics members):
// a plain uuid, no REFERENCES. No price, fee or payout column exists anywhere in this schema (design C23);
// a schema test holds that line.
import { pgSchema } from 'drizzle-orm/pg-core';

export const park = pgSchema('park');
