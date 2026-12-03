/**
 * Action item enums (CONTEXT.md section 6.2). Owned by the `actions` module, created early with the timeline
 * `details` schemas (`ACTION_CREATED`, `ACTION_UPDATED`). The `actions` build adds its own helpers to this folder.
 */
export const ActionStatus = {
  OPEN: 'OPEN',
  IN_PROGRESS: 'IN_PROGRESS',
  DONE: 'DONE',
  CANCELLED: 'CANCELLED',
} as const;
export type ActionStatus = (typeof ActionStatus)[keyof typeof ActionStatus];

export const ActionType = {
  MITIGATION: 'MITIGATION',
  FOLLOW_UP: 'FOLLOW_UP',
} as const;
export type ActionType = (typeof ActionType)[keyof typeof ActionType];
