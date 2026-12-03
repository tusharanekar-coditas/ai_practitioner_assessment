/**
 * Every kind of timeline entry (contract C4, timeline-postmortem spec section 4.1). The full list ships now,
 * so later modules never need an enum migration. A new type needs a spec change first.
 */
export const TimelineEntryType = {
  // incidents
  INCIDENT_DECLARED: 'INCIDENT_DECLARED',
  SEVERITY_CHANGED: 'SEVERITY_CHANGED',
  STATUS_CHANGED: 'STATUS_CHANGED',
  SERVICES_CHANGED: 'SERVICES_CHANGED',
  INCIDENT_DETAILS_CHANGED: 'INCIDENT_DETAILS_CHANGED',
  // people
  PARTICIPANT_JOINED: 'PARTICIPANT_JOINED',
  PARTICIPANT_ADDED: 'PARTICIPANT_ADDED',
  PARTICIPANT_ROLE_CHANGED: 'PARTICIPANT_ROLE_CHANGED',
  PARTICIPANT_LEFT: 'PARTICIPANT_LEFT',
  PARTICIPANT_REMOVED: 'PARTICIPANT_REMOVED',
  COMMANDER_CHANGED: 'COMMANDER_CHANGED',
  // actions
  ACTION_CREATED: 'ACTION_CREATED',
  ACTION_UPDATED: 'ACTION_UPDATED',
  // communications
  STAKEHOLDER_UPDATE_POSTED: 'STAKEHOLDER_UPDATE_POSTED',
  // timeline-postmortem
  NOTE: 'NOTE',
  POSTMORTEM_CREATED: 'POSTMORTEM_CREATED',
  POSTMORTEM_STATUS_CHANGED: 'POSTMORTEM_STATUS_CHANGED',
} as const;
export type TimelineEntryType = (typeof TimelineEntryType)[keyof typeof TimelineEntryType];
