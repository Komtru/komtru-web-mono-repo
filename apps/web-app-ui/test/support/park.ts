// Fixtures for the Park hub application screens (T-130). Shaped as the platform sends them; `answerWith` parses each
// one against its endpoint's schema, so a fixture that drifts from the contract fails the suite.
import { id } from './trade';

export const PARK_APP_ID = id(501);
export const LAGOS_ID = id(302);
export const IKEJA_ID = id(304);
export const FILE = { identity: id(601), evidence1: id(602), evidence2: id(603), replacement: id(604) };

export const parkApplication = (over: Record<string, unknown> = {}) => ({
  id: PARK_APP_ID,
  status: 'DRAFT',
  origin: 'SELF_SERVE',
  form: {},
  location: null,
  documents: [],
  changesRequested: [],
  lastDecision: null,
  hub: null,
  canEdit: true,
  submissionCount: 0,
  submittedAt: null,
  decidedAt: null,
  createdAt: '2026-12-01T10:00:00.000Z',
  ...over,
});

export const completeForm = {
  operatorName: 'God is Good Motors',
  branchName: 'Jibowu Park Hub',
  addressLine: 'Jibowu Bus Terminal',
  stateId: LAGOS_ID,
  cityId: IKEJA_ID,
  contactPhone: '+2348012345678',
  applicantFullName: 'Ada Obi',
};

export const identityDoc = {
  docType: 'IDENTITY_DOCUMENT',
  slot: 1,
  label: 'Government-issued ID',
  fileId: FILE.identity,
};
export const evidenceDoc = (slot: number, fileId: string) => ({
  docType: 'AUTHORIZATION_EVIDENCE',
  slot,
  label: 'Park authorization evidence',
  fileId,
});

export const completeApplication = (over: Record<string, unknown> = {}) =>
  parkApplication({
    form: completeForm,
    location: { stateName: 'Lagos', cityName: 'Ikeja' },
    documents: [identityDoc, evidenceDoc(1, FILE.evidence1)],
    ...over,
  });

export const inReview = completeApplication({
  status: 'IN_REVIEW',
  canEdit: false,
  submissionCount: 1,
  submittedAt: '2026-12-02T08:14:00.000Z',
});
