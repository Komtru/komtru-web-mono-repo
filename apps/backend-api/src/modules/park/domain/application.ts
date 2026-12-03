// What a Park hub application is made of (PH1 to PH5, T-091) and what makes it complete. Pure.
//
// There is no bank field and no payout field anywhere in it: hubs are never paid through Komtru, the
// agent collects the cash handling fee from the buyer (design C23, §7.7).

/** `IDENTITY_DOCUMENT` is PH2's ID upload. `AUTHORIZATION_EVIDENCE` is PH3's grid: the mandatory gate. */
export const DOCUMENT_TYPES = ['IDENTITY_DOCUMENT', 'AUTHORIZATION_EVIDENCE'] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

/** PH3 shows three evidence slots. The other type has one. */
export const MAX_SLOTS: Record<DocumentType, number> = {
  IDENTITY_DOCUMENT: 1,
  AUTHORIZATION_EVIDENCE: 3,
};

export interface ApplicationForm {
  /** PH1 "Motor park": the operator business, as in `God is Good Motors`. */
  operatorName: string;
  /** PH1 "Terminal / branch name". */
  branchName: string;
  addressLine: string;
  landmark: string;
  stateId: string;
  cityId: string;
  /** PH1 "Your phone number". */
  contactPhone: string;
  /** PH2 "Full name", as it appears on the ID. */
  applicantFullName: string;
  operatingHours?: string;
}

/** Required to submit, in the order the flow asks for them. `landmark` and `operatingHours` are optional. */
export const FORM_FIELDS = [
  'operatorName',
  'branchName',
  'addressLine',
  'stateId',
  'cityId',
  'contactPhone',
  'applicantFullName',
] as const satisfies readonly (keyof ApplicationForm)[];
export type FormField = (typeof FORM_FIELDS)[number];

/** Every field a staff reviewer may ask to be changed, required or not. */
export const CHANGEABLE_FIELDS = [
  ...FORM_FIELDS,
  'landmark',
  'operatingHours',
] as const satisfies readonly (keyof ApplicationForm)[];

export const missingFields = (form: Partial<ApplicationForm>): FormField[] =>
  FORM_FIELDS.filter((field) => {
    const value = form[field];
    return value === undefined || value === null || value.trim().length === 0;
  });

export interface DocumentSlot {
  docType: DocumentType;
  slot: number;
}

export type MissingDocument = 'IDENTITY_DOCUMENT' | 'AUTHORIZATION_EVIDENCE';

/** Submit is blocked without identity evidence and without authorization evidence (the photo gate). */
export const missingDocuments = (present: readonly DocumentSlot[]): MissingDocument[] =>
  DOCUMENT_TYPES.filter((type) => !present.some((entry) => entry.docType === type));

export type ChangeItem =
  | { kind: 'DOCUMENT'; key: string; note?: string | undefined }
  | { kind: 'FIELD'; key: string; note?: string | undefined };

export function validateChangeItems(
  items: readonly ChangeItem[],
): { ok: true } | { ok: false; reason: string } {
  if (items.length === 0) return { ok: false, reason: 'Name at least one document or field to change' };
  for (const item of items) {
    const known: readonly string[] = item.kind === 'DOCUMENT' ? DOCUMENT_TYPES : CHANGEABLE_FIELDS;
    if (!known.includes(item.key)) {
      return {
        ok: false,
        reason: `${item.key} is not a ${item.kind === 'DOCUMENT' ? 'document' : 'field'} on the form`,
      };
    }
  }
  return { ok: true };
}

export const DOCUMENT_LABELS: Record<DocumentType, string> = {
  IDENTITY_DOCUMENT: 'Government-issued ID',
  AUTHORIZATION_EVIDENCE: 'Proof of park authorization',
};

export const FIELD_LABELS: Record<(typeof CHANGEABLE_FIELDS)[number], string> = {
  operatorName: 'Motor park',
  branchName: 'Terminal or branch name',
  addressLine: 'Full address',
  stateId: 'State',
  cityId: 'City',
  contactPhone: 'Phone number',
  applicantFullName: 'Full name',
  landmark: 'Landmark',
  operatingHours: 'Operating hours',
};

export const labelFor = (item: Pick<ChangeItem, 'kind' | 'key'>): string =>
  (item.kind === 'DOCUMENT' ? DOCUMENT_LABELS : FIELD_LABELS)[item.key as never] ?? item.key;

/** The duplicate-hub guard compares these, so "Jibowu Terminal " and "jibowu terminal" are one claim. */
export const normalise = (value: string): string => value.trim().replace(/\s+/g, ' ').toLowerCase();
