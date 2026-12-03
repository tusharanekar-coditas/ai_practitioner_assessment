import type { IncidentRole } from '../incidents/enums.js';

/** Display and sort order of incident roles (people spec section 4.2). Within a role, oldest `roleSince` first. */
export const ROLE_ORDER: readonly IncidentRole[] = ['COMMANDER', 'COMMS_LEAD', 'RESPONDER', 'OBSERVER'];
