import type { ActionStatus } from './enums.js';
import { isOpenAction } from './transitions.js';

/**
 * ACT-6 (spec section 4.3): overdue when a due date is set, the action is open, and `today` is after the due date.
 * Both dates are `YYYY-MM-DD`, so a string comparison is a calendar comparison (plan A6).
 * `today` is the viewer's local calendar date; an action due today is not overdue.
 */
export function isOverdue(dueDate: string | null, status: ActionStatus, today: string): boolean {
  return dueDate !== null && isOpenAction(status) && today > dueDate;
}
