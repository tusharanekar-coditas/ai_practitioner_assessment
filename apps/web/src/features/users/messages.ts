import { ApiError } from '@/lib/api';

interface IncidentRef {
  id: string;
  number: string;
}

function incidentsOf(err: ApiError): IncidentRef[] {
  const list = err.details.incidents;
  return Array.isArray(list) ? (list as IncidentRef[]) : [];
}

/** User-facing text for a failed admin action (spec section 8). */
export function userActionErrorMessage(err: unknown): string {
  if (!(err instanceof ApiError)) return 'Something went wrong. Please try again.';
  switch (err.code) {
    case 'EMAIL_TAKEN':
      return 'A user with this email already exists.';
    case 'LAST_ADMIN':
      return 'At least one active Admin is required, so this Admin cannot be demoted or deactivated.';
    case 'SELF_ACTION_NOT_ALLOWED':
      return 'You cannot do this to your own account.';
    case 'USER_IS_COMMANDER': {
      // Plain incident numbers for now; they become links once the `incidents` pages exist.
      const numbers = incidentsOf(err).map((i) => i.number);
      const where = numbers.length > 0 ? numbers.join(', ') : 'an open incident';
      return `This user is Incident Commander of ${where}. Hand off the role before deactivating them.`;
    }
    case 'CONCURRENT_MODIFICATION':
      return 'This account was changed at the same time. Try again.';
    case 'NOT_FOUND':
      return 'This user no longer exists.';
    case 'FORBIDDEN':
      return 'You are not allowed to do this.';
    case 'VALIDATION_ERROR':
      return 'Some of the values are not valid. Check the form and try again.';
    case 'NETWORK_ERROR':
      return 'Could not reach the server. Check your connection and try again.';
    default:
      return 'Something went wrong. Please try again.';
  }
}
