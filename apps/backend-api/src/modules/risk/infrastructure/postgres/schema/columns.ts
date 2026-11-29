// The risk schema (M13 §3). Signals, restrictions and the review case, kept apart from reputation on
// purpose: M12 looks backward at behaviour, M13 looks at what is happening now. References to other modules'
// tables are soft uuids, as everywhere.
import { pgSchema } from 'drizzle-orm/pg-core';

export const risk = pgSchema('risk');
