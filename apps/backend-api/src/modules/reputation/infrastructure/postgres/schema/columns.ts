// The reputation schema (M12 §3). Behavioural trust, which is deliberately not the `trust` schema's
// identity confidence: the two are different axes and are never merged into one number (M12 §0).
// References to other modules' tables are soft uuids, as everywhere.
import { pgSchema } from 'drizzle-orm/pg-core';

export const reputation = pgSchema('reputation');
