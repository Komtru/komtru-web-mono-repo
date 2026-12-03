import type { Tx } from '../../../platform/events/publish.js';
// What the park module needs from other modules, as narrow questions rather than imports: the services
// below never name `files` or `geo`. `infrastructure/ports.ts` is the only file that binds these to the
// real barrels, so a service is testable with a stub and the module boundary is a list of functions.

export interface FileFacts {
  id: string;
  uploaderUserId: string;
  category: string;
  /** `ACTIVE` or `TOMBSTONED`. */
  status: string;
  /** `PENDING`, `READY` or `REJECTED`. */
  uploadState: string;
  contentType: string;
}

export interface LocationLabel {
  cityId: string;
  stateId: string;
  stateName: string;
  cityName: string;
  active: boolean;
}

export interface SignedDocument {
  url: string;
  expiresAt: Date | null;
  contentType: string;
}

export interface StaffViewer {
  userId: string;
  roles: readonly string[];
}

export interface ParkPorts {
  findFile(fileId: string): Promise<FileFacts | undefined>;
  /**
   * Idempotent. Grants the roles that hold `park.view` a read of one KYC document, and refuses a file that
   * is not attached to a Park application.
   */
  grantReviewerAccess(fileId: string): Promise<void>;
  /** Ends every reviewer grant on the file. Takes the caller's transaction, so it commits with the decision. */
  revokeReviewerAccess(fileId: string, tx: Tx): Promise<void>;
  /** True when the city exists, is active, and belongs to the state. */
  cityBelongsToState(stateId: string, cityId: string): Promise<boolean>;
  /** Inactive cities are included, flagged. Unknown ids are absent from the result. */
  locationLabels(cityIds: readonly string[]): Promise<LocationLabel[]>;
  /** Every city id of a state (the OP-09 state filter). */
  cityIdsOfState(stateId: string): Promise<string[]>;
  /** M20's one authorised path from a file id to bytes. Undefined when the file cannot be served. */
  signDocument(fileId: string, viewer: StaffViewer): Promise<SignedDocument | undefined>;
}
