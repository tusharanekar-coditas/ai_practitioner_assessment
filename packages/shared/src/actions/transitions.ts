// Action status rules shared by API and web (actions spec section 4.2). No I/O.
import { ActionStatus } from './enums.js';

/** Statuses reachable from each status. Same status is not a transition (the service treats it as a no-op first). */
export const ACTION_TRANSITIONS: Readonly<Record<ActionStatus, readonly ActionStatus[]>> = {
  OPEN: [ActionStatus.IN_PROGRESS, ActionStatus.DONE, ActionStatus.CANCELLED],
  IN_PROGRESS: [ActionStatus.OPEN, ActionStatus.DONE, ActionStatus.CANCELLED],
  DONE: [ActionStatus.OPEN],
  CANCELLED: [ActionStatus.OPEN],
};

/** `true` when the move from `from` to `to` is listed in spec section 4.2. `canTransition(x, x)` is `false`. */
export function canTransition(from: ActionStatus, to: ActionStatus): boolean {
  return ACTION_TRANSITIONS[from].includes(to);
}

/** Statuses an action may move to from `from`, in menu order. Returns a copy. */
export function allowedNextActionStatuses(from: ActionStatus): ActionStatus[] {
  return [...ACTION_TRANSITIONS[from]];
}

/** An open action is `OPEN` or `IN_PROGRESS` (spec section 4.2, terms). */
export function isOpenAction(status: ActionStatus): boolean {
  return status === ActionStatus.OPEN || status === ActionStatus.IN_PROGRESS;
}
