import type { ActionStatus, ActionType } from './enums.js';

/** Fields of an action that `action.updated` can report as changed (spec section 9.1). */
export type ActionField = 'title' | 'description' | 'ownerId' | 'dueDate' | 'status';

/** Payload parts of `action.created` (no free text, contract C5). On the bus it also carries the incident event base. */
export interface ActionCreatedEvent {
  actionId: string;
  ownerId: string;
  type: ActionType;
  status: ActionStatus;
}

/** Payload parts of `action.updated`. `ownerId` is the owner after the change. */
export interface ActionUpdatedEvent extends ActionCreatedEvent {
  fields: ActionField[];
}

export interface ActionEvents {
  'action.created': ActionCreatedEvent;
  'action.updated': ActionUpdatedEvent;
}

export type ActionEventName = keyof ActionEvents;
