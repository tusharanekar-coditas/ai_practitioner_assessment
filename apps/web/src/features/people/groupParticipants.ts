import type { IncidentRole, ParticipantView } from '@im/shared';
import { ROLE_ORDER } from '@im/shared';

export interface ParticipantGroup {
  role: IncidentRole;
  /** Heading text: `Commander`, `Comms Lead`, `Responders (2)`, `Observers (0)`. */
  heading: string;
  /** Oldest `roleSince` first (spec section 4.2). */
  participants: ParticipantView[];
  /** An empty group shows "None". */
  isEmpty: boolean;
}

const NAMES: Record<IncidentRole, string> = {
  COMMANDER: 'Commander',
  COMMS_LEAD: 'Comms Lead',
  RESPONDER: 'Responders',
  OBSERVER: 'Observers',
};

/** Roles whose heading carries a count, because they can hold many people. */
const COUNTED: ReadonlySet<IncidentRole> = new Set(['RESPONDER', 'OBSERVER']);

/** Groups participants in role order (PPL-6). Every role gets a group, empty ones included. Pure. */
export function groupParticipants(participants: readonly ParticipantView[]): ParticipantGroup[] {
  return ROLE_ORDER.map((role) => {
    const members = participants
      .filter((p) => p.role === role)
      .sort((a, b) => Date.parse(a.roleSince) - Date.parse(b.roleSince));
    return {
      role,
      heading: COUNTED.has(role) ? `${NAMES[role]} (${members.length})` : NAMES[role],
      participants: members,
      isEmpty: members.length === 0,
    };
  });
}
