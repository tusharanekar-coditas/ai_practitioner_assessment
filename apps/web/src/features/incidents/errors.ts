import { ApiError } from '@/lib/api';

/** User-facing text for a failed incident action (spec section 9.1). Never shows raw server text for unknown errors. */
export function incidentErrorMessage(err: unknown): string {
  if (!(err instanceof ApiError)) return 'Something went wrong. Please try again.';
  switch (err.code) {
    case 'INVALID_TRANSITION':
      return 'That status change is not allowed from the current status. The incident was refreshed.';
    case 'INCIDENT_CLOSED':
      return 'This incident is closed and read-only.';
    case 'POSTMORTEM_REQUIRED':
      return 'A SEV1 or SEV2 incident can only be closed after its postmortem is published.';
    case 'INVALID_SERVICE':
      return 'One of the selected services is unknown or archived. Pick services from the list.';
    case 'SERVICE_NAME_TAKEN':
      return 'A service with this name already exists.';
    case 'FORBIDDEN':
      return 'You are not allowed to do this.';
    case 'NOT_FOUND':
      return 'This could not be found. It may have been removed.';
    case 'VALIDATION_ERROR':
      return 'Some of the values are not valid. Check the form and try again.';
    case 'NETWORK_ERROR':
      return 'Could not reach the server. Check your connection and try again.';
    default:
      return 'Something went wrong. Please try again.';
  }
}

/** Codes where the page's data is probably stale: the caller refetches the incident after showing the message. */
export function shouldRefetchAfter(err: unknown): boolean {
  return (
    err instanceof ApiError &&
    ['INVALID_TRANSITION', 'INCIDENT_CLOSED', 'POSTMORTEM_REQUIRED', 'FORBIDDEN'].includes(err.code)
  );
}
