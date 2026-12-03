import { registerIncidentSlot } from '@/features/incidents/slots';
import { ActionsPanel } from './ActionsPanel';

/** Fills the `actions` slot of the incident page (incidents plan P9). Imported once by `index.ts`. */
registerIncidentSlot('actions', ActionsPanel);
