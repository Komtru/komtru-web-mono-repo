import { HOURS_AGO } from './kyc';
import { id } from './cases';

export const queueRow = (n: number, over: Record<string, unknown> = {}) => ({
  applicationId: id(700 + n),
  caseId: id(100 + n),
  caseNumber: `C-${String(3100 + n).padStart(6, '0')}`,
  caseState: 'OPEN',
  priority: 'NORMAL',
  slaStartedAt: HOURS_AGO(3),
  slaDueAt: '2099-11-11T10:00:00.000Z',
  ownerUserId: null,
  applicantUserId: id(300 + n),
  applicantPublicId: `KMT-U-PK12C${n}`,
  origin: 'SELF_SERVE',
  operatorName: 'Jibowu Motor Park',
  branchName: 'Terminal 2',
  cityId: id(500),
  cityName: 'Yaba',
  stateName: 'Lagos',
  status: 'SUBMITTED',
  submissionCount: 1,
  submittedAt: HOURS_AGO(3),
  ...over,
});

export const evidence = (over: Record<string, unknown> = {}) => ({
  identity: { level: 2, verified: true, documentSubmitted: true },
  authority: { evidenceSubmitted: true, evidenceCount: 2, confirmed: false, confirmedAt: null },
  hubDetails: { complete: true, duplicateOf: null, cityActive: true },
  documents: { present: ['IDENTITY_DOCUMENT', 'AUTHORIZATION_EVIDENCE'], missing: [], complete: true },
  ...over,
});

export const ADVISORY = {
  label: 'AI-suggested — not a decision',
  source: 'RULES_V1',
  suggestion: 'Confirm the authorization, then decide',
  rationale: ['Identity is verified', 'The proof of authorization is not yet confirmed'],
};

export const detail = (n: number, over: Record<string, unknown> = {}) => ({
  ...queueRow(n),
  form: {
    operatorName: 'Jibowu Motor Park',
    branchName: 'Terminal 2',
    addressLine: '14 Jibowu Street',
    landmark: 'Beside the bus stop',
    operatingHours: '06:00 to 20:00',
    contactPhone: '+2348012345678',
    applicantFullName: 'Ada Obi',
  },
  documents: [
    {
      docType: 'IDENTITY_DOCUMENT',
      slot: 1,
      label: 'Identity document',
      contentType: 'image/jpeg',
      viewable: true,
    },
    {
      docType: 'AUTHORIZATION_EVIDENCE',
      slot: 1,
      label: 'Proof of park authorization 1',
      contentType: 'application/pdf',
      viewable: true,
    },
    {
      docType: 'AUTHORIZATION_EVIDENCE',
      slot: 2,
      label: 'Proof of park authorization 2',
      contentType: 'application/pdf',
      viewable: false,
    },
  ],
  evidence: evidence(),
  unresolved: ['AUTHORITY'],
  advisory: ADVISORY,
  applicant: {
    userId: id(300 + n),
    publicId: `KMT-U-PK12C${n}`,
    username: 'adaobi',
    verificationLevel: 2,
    verificationLevelName: 'IDENTITY_VERIFIED',
    memberSince: '2026-01-02T00:00:00.000Z',
    trades: { total: 4, completed: 3 },
  },
  registeredByUserId: null,
  changesRequested: [],
  history: [
    {
      fromStatus: null,
      toStatus: 'DRAFT',
      actorType: 'APPLICANT',
      actorUserId: id(300 + n),
      reason: null,
      policyCitation: null,
      requested: [],
      createdAt: '2026-11-10T08:00:00.000Z',
    },
    {
      fromStatus: 'DRAFT',
      toStatus: 'SUBMITTED',
      actorType: 'APPLICANT',
      actorUserId: id(300 + n),
      reason: null,
      policyCitation: null,
      requested: [],
      createdAt: '2026-11-10T09:00:00.000Z',
    },
  ],
  ...over,
});

export const VIEWER = ['park.view'];
export const DECIDER = ['park.view', 'park.manage', 'cases.view'];

export const hubRow = (n: number, over: Record<string, unknown> = {}) => ({
  id: id(800 + n),
  code: `H-YAB-00${n}`,
  name: 'Jibowu Motor Park, Terminal 2',
  operatorName: 'Jibowu Motor Park',
  cityId: id(500),
  cityName: 'Yaba',
  stateName: 'Lagos',
  status: 'ACTIVE',
  operatingState: 'OPEN',
  verifiedAt: '2026-11-12T10:00:00.000Z',
  reviewDueAt: '2027-05-11T10:00:00.000Z',
  primaryAgent: { userId: id(300 + n), publicId: `KMT-U-PK12C${n}`, status: 'ACTIVE' },
  createdAt: '2026-11-12T10:00:00.000Z',
  ...over,
});

export const hubDetail = (n: number, over: Record<string, unknown> = {}) => ({
  ...hubRow(n),
  branch: 'Terminal 2',
  addressLine: '14 Jibowu Street',
  landmark: null,
  operatingHours: '06:00 to 20:00',
  applicationId: id(700 + n),
  agents: [
    {
      id: id(900 + n),
      userId: id(300 + n),
      publicId: `KMT-U-PK12C${n}`,
      username: 'adaobi',
      verificationLevelName: 'IDENTITY_VERIFIED',
      roleLabel: 'Primary agent',
      status: 'ACTIVE',
      canReceive: true,
      canInspect: true,
      canRelease: true,
      canAddStaff: true,
      grantedAt: '2026-11-12T10:00:00.000Z',
    },
    {
      id: id(950 + n),
      userId: id(350 + n),
      publicId: `KMT-U-PK99D${n}`,
      username: null,
      verificationLevelName: 'CONTACT_VERIFIED',
      roleLabel: 'Agent',
      status: 'ACTIVE',
      canReceive: true,
      canInspect: false,
      canRelease: false,
      canAddStaff: false,
      grantedAt: '2026-11-13T10:00:00.000Z',
    },
  ],
  history: [
    {
      action: 'ACTIVATED',
      actorUserId: id(900),
      reason: 'Application approved',
      detail: null,
      createdAt: '2026-11-12T10:00:00.000Z',
    },
  ],
  ...over,
});
