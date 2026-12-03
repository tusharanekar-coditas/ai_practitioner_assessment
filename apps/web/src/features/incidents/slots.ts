import type { IncidentDetail, IncidentStatus } from '@im/shared';
import { createElement, type ComponentType, type ReactNode } from 'react';

/** The places on the incident detail page that later modules fill (spec section 9.1, plan P9). */
export type IncidentSlotName = 'people' | 'actions' | 'updates' | 'postmortem' | 'timeline';

export interface IncidentSlotProps {
  incident: IncidentDetail;
}

const slots = new Map<IncidentSlotName, ComponentType<IncidentSlotProps>>();

/**
 * Registers the component that fills a slot of the detail page. A later module adds one line (for example
 * `registerIncidentSlot('people', PeoplePanel)`) and does not edit the incidents components. Registering a slot twice
 * replaces the earlier component.
 */
export function registerIncidentSlot(
  name: IncidentSlotName,
  component: ComponentType<IncidentSlotProps>,
): void {
  slots.set(name, component);
}

/**
 * Renders the component registered for `name`. With nothing registered it renders `fallback`, or nothing: an empty
 * slot takes no space.
 */
export function IncidentSlot({
  name,
  incident,
  fallback = null,
}: {
  name: IncidentSlotName;
  incident: IncidentDetail;
  fallback?: ReactNode;
}): ReactNode {
  const Component = slots.get(name);
  return Component ? createElement(Component, { incident }) : fallback;
}

export interface StatusChangeContext {
  /** The incident after the change. */
  incident: IncidentDetail;
  from: IncidentStatus;
  to: IncidentStatus;
}

export type StatusChangeHook = (context: StatusChangeContext) => void;

const statusHooks = new Set<StatusChangeHook>();

/**
 * Registers a function called once after every successful status change made from this page (for the
 * "post a stakeholder update?" prompt, COM-4). Returns a function that removes it.
 */
export function registerStatusChangeHook(hook: StatusChangeHook): () => void {
  statusHooks.add(hook);
  return () => statusHooks.delete(hook);
}

export function runStatusChangeHooks(context: StatusChangeContext): void {
  for (const hook of statusHooks) hook(context);
}

/** For tests: forget every registered slot and hook. */
export function resetIncidentSlots(): void {
  slots.clear();
  statusHooks.clear();
}
