import { ApiError } from '@/lib/api';

/** Plain text for every error code an action change can return (actions spec sections 6, 8). */
export const ACTION_ERROR_MESSAGES: Record<string, string> = {
  INVALID_OWNER: 'That person cannot own this action. Pick an active user.',
  INCIDENT_CLOSED: 'This incident is closed, so this action can no longer be changed.',
  FORBIDDEN: 'Only the owner or the Incident Commander can do this.',
  INVALID_TRANSITION: 'The action cannot move to that status from its current one. The list was refreshed.',
  NOT_FOUND: 'This action could not be found. It may have been removed.',
  VALIDATION_ERROR: 'Some of the values are not valid. Check them and try again.',
  NETWORK_ERROR: 'Could not reach the server. Check your connection and try again.',
};

const FALLBACK = 'Something went wrong. Please try again.';

/** User-facing text for a failed action change. Never shows raw server text. */
export function actionErrorMessage(err: unknown): string {
  if (!(err instanceof ApiError)) return FALLBACK;
  return ACTION_ERROR_MESSAGES[err.code] ?? FALLBACK;
}

/** Codes that mean what is on screen is probably stale: the lists are refetched (plan section 5.3). */
const STALE_CODES = new Set(['INCIDENT_CLOSED', 'INVALID_TRANSITION', 'FORBIDDEN', 'NOT_FOUND']);

export function shouldRefetchActionsAfter(err: unknown): boolean {
  return err instanceof ApiError && STALE_CODES.has(err.code);
}
