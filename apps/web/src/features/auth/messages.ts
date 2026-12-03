import { ApiError } from '@/lib/api';

/** "10 minutes", "1 minute". Rounds up so the user never retries too early. */
export function formatRetryDelay(seconds: number): string {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
}

function retrySeconds(err: ApiError): number {
  const fromDetails = err.details.retryAfterSeconds;
  return err.retryAfterSeconds ?? (typeof fromDetails === 'number' ? fromDetails : 60);
}

/** User-facing text for a failed login. Never says which part (email or password) was wrong (AU-R3). */
export function loginErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.code) {
      case 'INVALID_CREDENTIALS':
        return 'Invalid email or password.';
      case 'TOO_MANY_ATTEMPTS':
        return `Too many attempts. Try again in ${formatRetryDelay(retrySeconds(err))}.`;
      case 'VALIDATION_ERROR':
        return 'Check your email and password and try again.';
      case 'NETWORK_ERROR':
        return 'Could not reach the server. Check your connection and try again.';
    }
  }
  return 'Something went wrong. Please try again.';
}

/** Only same-site paths are allowed as a post-login target (no open redirect). */
export function safeNextPath(next: string | null): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/login')) return '/';
  return next;
}
