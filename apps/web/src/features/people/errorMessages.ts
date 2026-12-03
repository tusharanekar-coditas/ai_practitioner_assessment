import { ApiError } from '@/lib/api';

/** Plain text for every error code a people action can return (people spec sections 7.2 and 8). */
export const PEOPLE_ERROR_MESSAGES: Record<string, string> = {
  PARTICIPANT_NOT_FOUND: 'That person is not part of this incident any more. The list was refreshed.',
  ALREADY_PARTICIPANT: 'That person is already part of this incident.',
  COMMS_LEAD_TAKEN: 'This incident already has a Comms Lead. Change their role first.',
  COMMANDER_MUST_HAND_OFF: 'The Incident Commander must hand off command first.',
  ALREADY_COMMANDER: 'That person is already the Incident Commander.',
  USER_INACTIVE: 'That account is deactivated, so it cannot be added or given a role.',
  CONCURRENT_UPDATE: 'Someone else changed people on this incident. Refreshed — try again.',
  INCIDENT_CLOSED: 'This incident is closed and read-only.',
  FORBIDDEN: 'You are not allowed to do this.',
  NOT_FOUND: 'This could not be found. It may have been removed.',
  VALIDATION_ERROR: 'Some of the values are not valid. Check them and try again.',
  NETWORK_ERROR: 'Could not reach the server. Check your connection and try again.',
};

const FALLBACK = 'Something went wrong. Please try again.';

/** User-facing text for a failed people action. Never shows raw server text. */
export function peopleErrorMessage(err: unknown): string {
  if (!(err instanceof ApiError)) return FALLBACK;
  return PEOPLE_ERROR_MESSAGES[err.code] ?? FALLBACK;
}

/** Codes that mean the list on screen is probably stale: the participants are refetched. */
const STALE_CODES = new Set([
  'PARTICIPANT_NOT_FOUND',
  'ALREADY_PARTICIPANT',
  'COMMS_LEAD_TAKEN',
  'COMMANDER_MUST_HAND_OFF',
  'ALREADY_COMMANDER',
  'CONCURRENT_UPDATE',
  'INCIDENT_CLOSED',
  'FORBIDDEN',
]);

export function shouldRefetchPeopleAfter(err: unknown): boolean {
  return err instanceof ApiError && STALE_CODES.has(err.code);
}
