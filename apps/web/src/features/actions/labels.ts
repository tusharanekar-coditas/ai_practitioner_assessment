import type { ActionStatus, ActionType } from '@im/shared';

export const ACTION_STATUS_LABELS: Record<ActionStatus, string> = {
  OPEN: 'Open',
  IN_PROGRESS: 'In progress',
  DONE: 'Done',
  CANCELLED: 'Cancelled',
};

export const ACTION_TYPE_LABELS: Record<ActionType, string> = {
  MITIGATION: 'Mitigation',
  FOLLOW_UP: 'Follow-up',
};
