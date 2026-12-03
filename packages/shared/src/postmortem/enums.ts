/**
 * Postmortem status (CONTEXT.md section 6.2). Owned by `timeline-postmortem`, created early with the timeline
 * `details` schema `POSTMORTEM_STATUS_CHANGED`. The postmortem build adds sections and schemas to this folder.
 */
export const PostmortemStatus = {
  DRAFT: 'DRAFT',
  IN_REVIEW: 'IN_REVIEW',
  PUBLISHED: 'PUBLISHED',
} as const;
export type PostmortemStatus = (typeof PostmortemStatus)[keyof typeof PostmortemStatus];
