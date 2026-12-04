import { DOCUMENT_TYPES } from '../../../domain/application.js';
import { HUB_STATUSES, LIFECYCLE_ACTIONS, OPERATING_STATES } from '../../../domain/hub.js';
import { PARCEL_STATUSES } from '../../../domain/parcel.js';
import { PIN_LEGS } from '../../../domain/pin.js';
import { SEAL_STATES } from '../../../domain/seal.js';
import { PARK_APPLICATION_STATUSES } from '../../../domain/status.js';
import { park } from './columns.js';

export const APPLICATION_ORIGINS = ['SELF_SERVE', 'TRUSTOPS_REGISTERED'] as const;
export const EVENT_ACTOR_TYPES = ['APPLICANT', 'STAFF', 'SYSTEM'] as const;
export const AGENT_ROLE_LABELS = ['PRIMARY_AGENT', 'STAFF'] as const;
export const AGENT_STATUSES = ['INVITED', 'ACTIVE', 'SUSPENDED', 'REMOVED'] as const;
export { PIN_LEGS, SEAL_STATES };
export const CUSTODY_EVENT_KINDS = [
  'DROPOFF_RECEIVED',
  'ARRIVAL_LOGGED',
  'INSPECTED',
  'PIN_ATTEMPT',
  'RELEASED',
  'EXCEPTION_RAISED',
  'EXCEPTION_CLEARED',
  'DISPATCHED',
] as const;

export const hubStatus = park.enum('hub_status', [...HUB_STATUSES]);
export const operatingState = park.enum('operating_state', [...OPERATING_STATES]);
export const lifecycleAction = park.enum('lifecycle_action', [...LIFECYCLE_ACTIONS]);
export const applicationStatus = park.enum('application_status', [...PARK_APPLICATION_STATUSES]);
export const applicationOrigin = park.enum('application_origin', [...APPLICATION_ORIGINS]);
export const documentType = park.enum('document_type', [...DOCUMENT_TYPES]);
export const eventActorType = park.enum('event_actor_type', [...EVENT_ACTOR_TYPES]);
export const agentRoleLabel = park.enum('agent_role_label', [...AGENT_ROLE_LABELS]);
export const agentStatus = park.enum('agent_status', [...AGENT_STATUSES]);
export const parcelStatus = park.enum('parcel_status', [...PARCEL_STATUSES]);
export const pinLeg = park.enum('pin_leg', [...PIN_LEGS]);
export const sealState = park.enum('seal_state', [...SEAL_STATES]);
export const custodyEventKind = park.enum('custody_event_kind', [...CUSTODY_EVENT_KINDS]);

export type CustodyEventKind = (typeof CUSTODY_EVENT_KINDS)[number];
export type EventActorType = (typeof EVENT_ACTOR_TYPES)[number];
export type ApplicationOrigin = (typeof APPLICATION_ORIGINS)[number];
