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

/** M20's upload ticket, as much of it as this module hands to a client. */
export interface CustodyUploadTicket {
  fileId: string;
  cloudName: string;
  uploadUrl: string;
  params: Record<string, string>;
  maxBytes: number;
  expiresAt: Date;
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

  /** The trade behind a trade code (`KMT-7398512-NG`), for logging an arrival by code (U2). */
  findTradeIdByCode(tradeCode: string): Promise<string | undefined>;

  /** Trade codes for a page of parcels, so an agent reads the reference the parties quote. */
  tradeCodes(tradeIds: readonly string[]): Promise<Map<string, string>>;

  /**
   * A `CUSTODY_EVIDENCE` upload ticket with the capture hub stamped on it.
   *
   * The hub is this module's to supply (design §7.3): M20 takes `captureHubId` precisely so that a
   * client never gets to claim one.
   */
  createCustodyUploadTicket(input: {
    uploaderUserId: string;
    hubId: string;
    contentType: string;
  }): Promise<CustodyUploadTicket>;

  /**
   * Tells M20 the custody photo's bytes landed, for a file THIS hub's ticket issued.
   *
   * The consumer finalize route is `CONSUMER`-scoped, so a `LOGISTICS` session is refused by the
   * scope gate before any handler runs — an agent could upload a photo and never be able to
   * complete it, which left every inspection failing on a photo that could not reach READY. Park
   * carries its own finalize rather than widening that route, because `POST /files/:id/finalize` is
   * the consumer upload path for KYC and trade evidence and a logistics session has no business on
   * it.
   *
   * The hub is this module's to supply, exactly as it is for the ticket: the port refuses a file
   * that is not a `CUSTODY_EVIDENCE` capture at `hubId`, so an agent cannot finalize another hub's
   * photo even if they learn its id.
   */
  finalizeCustodyPhoto(input: {
    fileId: string;
    uploaderUserId: string;
    hubId: string;
  }): Promise<{ fileId: string; uploadState: string }>;

  /**
   * Refuses a photo that is not a finished `CUSTODY_EVIDENCE` file captured at this hub.
   *
   * Without it an agent could attach any file id they know to a custody event — including another
   * hub's photo of an intact seal, which is exactly the evidence a custody dispute turns on.
   */
  assertCustodyPhoto(fileId: string, hubId: string): Promise<void>;
}
