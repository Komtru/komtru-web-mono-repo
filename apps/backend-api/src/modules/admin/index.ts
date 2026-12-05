// The admin module's public surface (T-103, M14). Deliberately small: a module reaches this for
// the module factory and the impersonation port, and for nothing else.
export { createAdminModule, createImpersonationPort, type AdminModuleOptions } from './module.js';
export { adminActionLog } from './infrastructure/postgres/schema/actionLog.js';
export { impersonationSessions } from './infrastructure/postgres/schema/impersonation.js';
export { liveSessionFor, type ImpersonationView } from './services/impersonation.service.js';
export { rowFor, writeAdminAction, type AdminActionRow } from './services/actionLog.service.js';
