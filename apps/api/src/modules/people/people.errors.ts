import { PeopleErrorCode } from '@im/shared';
import { AppError, conflict, forbidden } from '../../common/errors';
import type { Ok, Result } from './people.domain';

/** `404 PARTICIPANT_NOT_FOUND`: the target (or the caller, for leave and self role change) is not a participant. */
export const participantNotFound = () =>
  new AppError(404, PeopleErrorCode.PARTICIPANT_NOT_FOUND, 'This user is not a participant of the incident');

const MESSAGES: Record<string, string> = {
  ALREADY_PARTICIPANT: 'This user is already a participant of the incident',
  COMMS_LEAD_TAKEN: 'This incident already has a Comms Lead. Change their role first',
  COMMANDER_MUST_HAND_OFF: 'The Incident Commander must hand off command first',
  ALREADY_COMMANDER: 'This user is already the Incident Commander',
  USER_INACTIVE: 'This user is deactivated',
};

/** Maps a failure code of `people.domain.ts` to its HTTP error (spec section 7.2). */
export function errorFor(code: string): AppError {
  switch (code) {
    case 'FORBIDDEN':
      return forbidden('You do not have the incident role required for this');
    case 'PARTICIPANT_NOT_FOUND':
      return participantNotFound();
    default: {
      const message = MESSAGES[code];
      // NO_CHANGE is not an error: the flows answer it before they unwrap. Anything else is a programming error.
      if (!message) throw new Error(`No HTTP error for domain code ${code}`);
      return conflict(code, message);
    }
  }
}

/** Returns the success value of a domain result, or throws its mapped `AppError`. */
export function unwrap<C extends string, T extends object>(result: Result<C, T>): Ok<T> {
  if (result.ok) return result;
  throw errorFor(result.code);
}
