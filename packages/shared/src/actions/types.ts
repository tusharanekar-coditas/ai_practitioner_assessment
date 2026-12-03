import type { z } from 'zod';
import type { actionItemViewSchema } from './schemas.js';

/**
 * An action item as every logged-in user sees it (spec section 4.4). The foreign keys `incidentId`, `ownerId` and
 * `createdById` are replaced by the refs `incident`, `owner` and `createdBy`. `permissions` is computed for the caller.
 */
export type ActionItemView = z.infer<typeof actionItemViewSchema>;
