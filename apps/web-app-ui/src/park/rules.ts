import type { ParkApplication, ParkChangeItem, ParkDocumentType, ParkFormField } from '@komtru/api-client';

// What the Park hub application screens decide, as data (T-130): which screen a person sees for their application,
// which step holds each field, what a step saves and what a requested change is called. No React here, so the rules
// are tested without a DOM.
//
// There is no bank, account or payout field anywhere in this flow. A hub is never paid through Komtru: the agent
// collects the cash handling fee from the buyer (design C23), so the reference's PH4 is an acknowledgement only.

export const PARK_STEPS = ['register', 'identity', 'authorization', 'payout', 'review'] as const;
export type ParkStep = (typeof PARK_STEPS)[number];

const REGISTER_HREF = '/hub/register';
export const STEP_HREF: Record<ParkStep, string> = {
  register: REGISTER_HREF,
  identity: `${REGISTER_HREF}/identity`,
  authorization: `${REGISTER_HREF}/authorization`,
  payout: `${REGISTER_HREF}/payout`,
  review: `${REGISTER_HREF}/review`,
};
export const SUBMITTED_HREF = `${REGISTER_HREF}/submitted`;
export const APPLICATION_HREF = '/hub/application';
export const CHANGES_HREF = `${APPLICATION_HREF}/changes`;
export const ACCOUNT_HREF = '/account';

export const MAX_SLOTS: Record<ParkDocumentType, number> = {
  IDENTITY_DOCUMENT: 1,
  AUTHORIZATION_EVIDENCE: 3,
};

export type ParkPhase =
  'NOT_STARTED' | 'DRAFTING' | 'IN_REVIEW' | 'CHANGES_REQUESTED' | 'APPROVED' | 'REJECTED';

export function phaseOf(application: ParkApplication | null): ParkPhase {
  if (application === null) return 'NOT_STARTED';
  switch (application.status) {
    case 'DRAFT':
      return 'DRAFTING';
    case 'SUBMITTED':
    case 'IN_REVIEW':
      return 'IN_REVIEW';
    case 'CHANGES_REQUESTED':
      return 'CHANGES_REQUESTED';
    case 'APPROVED':
      return 'APPROVED';
    case 'REJECTED':
      return 'REJECTED';
  }
}

/** The Account row's state (design §7.6): what the Park Agent item says and where it opens. */
export function accountRowFor(
  application: ParkApplication | null,
  parkUrl: string,
): { href: string; status: string; external: boolean } {
  switch (phaseOf(application)) {
    case 'NOT_STARTED':
      return { href: STEP_HREF.register, status: 'Not yet set up', external: false };
    case 'DRAFTING':
      return { href: STEP_HREF.register, status: 'Application started', external: false };
    case 'IN_REVIEW':
      return { href: APPLICATION_HREF, status: 'Application in review', external: false };
    case 'CHANGES_REQUESTED':
      return { href: CHANGES_HREF, status: 'Changes requested', external: false };
    case 'REJECTED':
      return { href: APPLICATION_HREF, status: 'Application not approved', external: false };
    case 'APPROVED':
      return { href: parkUrl, status: 'Active', external: true };
  }
}

export interface ParkValues {
  operatorName: string;
  branchName: string;
  addressLine: string;
  stateId: string;
  cityId: string;
  contactPhone: string;
  applicantFullName: string;
}

export const EMPTY_VALUES: ParkValues = {
  operatorName: '',
  branchName: '',
  addressLine: '',
  stateId: '',
  cityId: '',
  contactPhone: '',
  applicantFullName: '',
};

export function valuesFrom(application: ParkApplication | null): ParkValues {
  const form = application?.form;
  return {
    operatorName: form?.operatorName ?? '',
    branchName: form?.branchName ?? '',
    addressLine: form?.addressLine ?? '',
    stateId: form?.stateId ?? '',
    cityId: form?.cityId ?? '',
    contactPhone: form?.contactPhone ?? '',
    applicantFullName: form?.applicantFullName ?? '',
  };
}

/** The backend's phone rule, so a number it would refuse is caught before the call. */
export const PHONE_PATTERN = /^\+?[0-9][0-9 ()-]{6,19}$/;

export const registerComplete = (values: ParkValues): boolean =>
  values.operatorName.trim() !== '' &&
  values.branchName.trim() !== '' &&
  values.addressLine.trim() !== '' &&
  values.stateId !== '' &&
  values.cityId !== '' &&
  PHONE_PATTERN.test(values.contactPhone.trim());

export const countDocuments = (application: ParkApplication | null, docType: ParkDocumentType): number =>
  application?.documents.filter((document) => document.docType === docType).length ?? 0;

export const identityComplete = (values: ParkValues, application: ParkApplication | null): boolean =>
  values.applicantFullName.trim() !== '' && countDocuments(application, 'IDENTITY_DOCUMENT') >= 1;

export const authorizationComplete = (application: ParkApplication | null): boolean =>
  countDocuments(application, 'AUTHORIZATION_EVIDENCE') >= 1;

/** The body a step sends: only the fields the step owns, so one step never overwrites another's answers. */
export function stepBody(
  step: 'register' | 'identity',
  values: ParkValues,
): Partial<Record<ParkFormField, string>> {
  if (step === 'register') {
    return {
      operatorName: values.operatorName.trim(),
      branchName: values.branchName.trim(),
      addressLine: values.addressLine.trim(),
      stateId: values.stateId,
      cityId: values.cityId,
      contactPhone: values.contactPhone.trim(),
    };
  }
  return { applicantFullName: values.applicantFullName.trim() };
}

/** The first step a person still has to finish, so "continue" goes to the right screen. */
export function nextStep(application: ParkApplication | null): ParkStep {
  const values = valuesFrom(application);
  if (!registerComplete(values)) return 'register';
  if (!identityComplete(values, application)) return 'identity';
  if (!authorizationComplete(application)) return 'authorization';
  return 'payout';
}

export const FIELD_LABEL: Record<ParkFormField, string> = {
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

export const DOCUMENT_LABEL: Record<ParkDocumentType, string> = {
  IDENTITY_DOCUMENT: 'Government-issued ID',
  AUTHORIZATION_EVIDENCE: 'Park authorization letter or evidence',
};

export function changeLabel(item: Pick<ParkChangeItem, 'kind' | 'key'>): string {
  if (item.kind === 'DOCUMENT') return DOCUMENT_LABEL[item.key as ParkDocumentType] ?? item.key;
  return FIELD_LABEL[item.key as ParkFormField] ?? item.key;
}

/** Which step holds a requested change. */
export function stepForChange(item: Pick<ParkChangeItem, 'kind' | 'key'>): ParkStep {
  if (item.kind === 'DOCUMENT') return item.key === 'IDENTITY_DOCUMENT' ? 'identity' : 'authorization';
  if (item.key === 'applicantFullName') return 'identity';
  return 'register';
}
