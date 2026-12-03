import { z } from 'zod';
import { IncidentStatus } from '../incidents/enums.js';
import { paginationQuerySchema } from '../pagination.js';
import { calendarDateSchema } from './calendar-date.js';
import { ActionStatus, ActionType } from './enums.js';

export const ACTION_TITLE_MAX = 200;
export const ACTION_DESCRIPTION_MAX = 5000;

const statusSchema = z.nativeEnum(ActionStatus);
const typeSchema = z.nativeEnum(ActionType);

/** 1-200 chars after trimming (spec section 4.1). */
export const actionTitleSchema = z
  .string()
  .trim()
  .min(1, 'Title is required')
  .max(ACTION_TITLE_MAX, `Title must be at most ${ACTION_TITLE_MAX} characters`);

/** 0-5000 chars after trimming. An empty string becomes `null` (plan A13). */
export const actionDescriptionSchema = z
  .string()
  .trim()
  .max(ACTION_DESCRIPTION_MAX, `Description must be at most ${ACTION_DESCRIPTION_MAX} characters`)
  .transform((value) => (value === '' ? null : value))
  .nullable();

const createFields = {
  title: actionTitleSchema,
  ownerId: z.string().uuid('Pick an owner'),
  description: actionDescriptionSchema.optional(),
  dueDate: calendarDateSchema.nullable().optional(),
};

/** `POST /incidents/:incidentId/action-items` (UC-1). Never takes `postmortemId` or `status` (AC-R4). */
export const createActionItemSchema = z.object({ type: typeSchema, ...createFields }).strict();
export type CreateActionItemInput = z.infer<typeof createActionItemSchema>;

/** Body of a follow-up from the postmortem: the create shape without `type` (PM-3, spec UC-8). */
export const createFollowUpInputSchema = z.object(createFields).strict();
export type CreateFollowUpInput = z.infer<typeof createFollowUpInputSchema>;

/** `PATCH /action-items/:id` (UC-3). `{}` is allowed and changes nothing. `status` has its own endpoint. */
export const updateActionItemSchema = z
  .object({
    title: actionTitleSchema.optional(),
    description: actionDescriptionSchema.optional(),
    ownerId: z.string().uuid('Pick an owner').optional(),
    dueDate: calendarDateSchema.nullable().optional(),
  })
  .strict();
export type UpdateActionItemInput = z.infer<typeof updateActionItemSchema>;

/** `POST /action-items/:id/status` (UC-2). */
export const changeActionStatusSchema = z.object({ status: statusSchema }).strict();
export type ChangeActionStatusInput = z.infer<typeof changeActionStatusSchema>;

/** Path params: both ids are UUIDs (plan A16). */
export const incidentActionsParamsSchema = z.object({ incidentId: z.string().uuid() });
export const actionItemParamsSchema = z.object({ id: z.string().uuid() });

const statusList = z.array(statusSchema).min(1);
/** A comma-separated list (`?status=OPEN,DONE`) or a repeated param becomes an array (plan A14). */
const csv = (value: unknown): unknown => (typeof value === 'string' ? value.split(',') : value);

/** `GET /incidents/:incidentId/action-items` query (UC-4). */
export const actionItemQuerySchema = paginationQuerySchema
  .extend({
    status: z.preprocess(csv, statusList.optional()),
    type: typeSchema.optional(),
  })
  .strict();
export type ActionItemQuery = z.infer<typeof actionItemQuerySchema>;

export const MY_ACTION_SORTS = ['dueDate', 'createdAt', 'updatedAt'] as const;
export const DEFAULT_MY_ACTION_STATUSES: ActionStatus[] = [ActionStatus.OPEN, ActionStatus.IN_PROGRESS];

/** `GET /me/action-items` query (UC-6). `status=ALL` must be alone (plan A14). */
export const myActionItemQuerySchema = paginationQuerySchema
  .extend({
    status: z.preprocess(
      (value) => (value === 'ALL' ? 'ALL' : csv(value)),
      z.union([z.literal('ALL'), statusList]).default(DEFAULT_MY_ACTION_STATUSES),
    ),
    type: typeSchema.optional(),
    dueBefore: calendarDateSchema.optional(),
    sort: z.enum(MY_ACTION_SORTS).default('dueDate'),
    order: z.enum(['asc', 'desc']).default('asc'),
  })
  .strict();
export type MyActionItemQuery = z.infer<typeof myActionItemQuerySchema>;

/** The `ActionItemView` shape as a schema (spec section 4.4). Timestamps are ISO 8601 UTC, `dueDate` is `YYYY-MM-DD`. */
export const actionItemViewSchema = z.object({
  id: z.string().uuid(),
  postmortemId: z.string().uuid().nullable(),
  type: typeSchema,
  title: z.string(),
  description: z.string().nullable(),
  status: statusSchema,
  dueDate: calendarDateSchema.nullable(),
  endedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  owner: z.object({ id: z.string().uuid(), name: z.string(), isActive: z.boolean() }),
  createdBy: z.object({ id: z.string().uuid(), name: z.string() }),
  incident: z.object({
    id: z.string().uuid(),
    /** Readable number, `INC-0042`. */
    number: z.string(),
    title: z.string(),
    status: z.nativeEnum(IncidentStatus),
  }),
  permissions: z.object({ canChangeStatus: z.boolean(), canEdit: z.boolean() }),
});
