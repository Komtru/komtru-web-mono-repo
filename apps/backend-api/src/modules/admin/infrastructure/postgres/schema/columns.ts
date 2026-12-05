// The admin schema (T-103): what a staff member did, and why.
//
// It is NOT the staff roster and it is NOT the role model — both of those are identity's, by
// decision C2, and this module stores neither. What lives here is the cross-module record of
// administrative action: one row per admin request, and the impersonation sessions that are the
// one administrative action powerful enough to need a record of its own.
import { pgSchema } from 'drizzle-orm/pg-core';

export const admin = pgSchema('admin');
