import { z } from 'zod';
import { paginationQuerySchema } from '../pagination.js';

/**
 * `GET /incidents/:id/timeline` query (UC-7 of incidents). `order=asc` is oldest first (the default).
 * The `timeline-postmortem` build extends this with `types`.
 */
export const timelineQuerySchema = paginationQuerySchema.extend({
  order: z.enum(['asc', 'desc']).default('asc'),
});
export type TimelineQuery = z.infer<typeof timelineQuerySchema>;

export const timelineIncidentParamSchema = z.object({ id: z.string().uuid() });
