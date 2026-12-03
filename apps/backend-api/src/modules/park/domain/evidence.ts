// The evidence matrix for a hub application (T-091, TO-PA2): identity, authority, hub details. Evidence
// for a person, never a decision. The only things derived from it are the scalar facts the advisory reads
// and the list of checks still unresolved, which is what refuses an approval.
import type { CaseFacts } from '../../cases/index.js';
import type { MissingDocument } from './application.js';

export const IDENTITY_VERIFIED_LEVEL = 2;

export interface EvidenceMatrix {
  identity: {
    /** `users.verification_level` as a number, 0 to 4. */
    level: number;
    verified: boolean;
    documentSubmitted: boolean;
  };
  authority: {
    evidenceSubmitted: boolean;
    evidenceCount: number;
    /** A reviewer's own confirmation, after reading the evidence. Nothing automatic sets it. */
    confirmed: boolean;
    confirmedAt: Date | null;
  };
  hubDetails: {
    complete: boolean;
    /** Another live hub already claims this operator, branch and address. */
    duplicateOf: string | null;
    cityActive: boolean;
  };
  documents: { present: string[]; missing: MissingDocument[]; complete: boolean };
}

export type UnresolvedCheck = 'IDENTITY' | 'AUTHORITY' | 'HUB_DETAILS' | 'DUPLICATE_HUB';

/** "Activation is refused while any check is unresolved." */
export function unresolvedChecks(matrix: EvidenceMatrix): UnresolvedCheck[] {
  const open: UnresolvedCheck[] = [];
  if (!matrix.identity.verified) open.push('IDENTITY');
  if (!matrix.authority.evidenceSubmitted || !matrix.authority.confirmed) open.push('AUTHORITY');
  if (!matrix.hubDetails.complete || !matrix.hubDetails.cityActive) open.push('HUB_DETAILS');
  if (matrix.hubDetails.duplicateOf !== null) open.push('DUPLICATE_HUB');
  return open;
}

export function deriveFacts(matrix: EvidenceMatrix): CaseFacts {
  return {
    checklistComplete: matrix.hubDetails.complete && matrix.documents.complete,
    identityLevel: matrix.identity.level,
    identityVerified: matrix.identity.verified,
    documentsComplete: matrix.documents.complete,
    authorityConfirmed: matrix.authority.confirmed,
    duplicateHub: matrix.hubDetails.duplicateOf !== null,
  };
}
