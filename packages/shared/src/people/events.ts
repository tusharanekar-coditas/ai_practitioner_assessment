import type { IncidentRole } from '../incidents/enums.js';

/**
 * Payload parts of the six people domain events (spec section 9.1). On the bus each also carries `incidentId`,
 * `actorId` and `occurredAt`. No free text. A hand-off or reassign emits only `participant.commander-changed`.
 */
export interface ParticipantEvents {
  'participant.joined': { userId: string; role: IncidentRole };
  'participant.added': { userId: string; role: IncidentRole };
  'participant.role-changed': { userId: string; from: IncidentRole; to: IncidentRole };
  'participant.left': { userId: string; role: IncidentRole };
  'participant.removed': { userId: string; role: IncidentRole };
  'participant.commander-changed': {
    fromUserId: string;
    toUserId: string;
    formerCommanderRole: IncidentRole;
  };
}

export type ParticipantEventName = keyof ParticipantEvents;
