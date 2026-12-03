import { z } from 'zod';
import { paginationQuerySchema } from '../pagination.js';
import { IncidentStatus, Severity } from './enums.js';

/** Largest value of a Postgres `integer`, the type of the incident number sequence. */
const MAX_SEQ = 2_147_483_647;

export const TITLE_MAX = 200;
export const SUMMARY_MAX = 5000;
export const NOTE_MAX = 1000;
export const MAX_SERVICES_PER_INCIDENT = 20;
export const SERVICE_NAME_MAX = 100;
export const SERVICE_DESCRIPTION_MAX = 1000;

const severitySchema = z.nativeEnum(Severity);
const statusSchema = z.nativeEnum(IncidentStatus);

/** 1-200 chars after trimming (spec section 5.2). */
export const incidentTitleSchema = z
  .string()
  .trim()
  .min(1, 'Title is required')
  .max(TITLE_MAX, `Title must be at most ${TITLE_MAX} characters`);

/** 1-5000 chars after trimming. Line breaks inside the text are kept (I1). */
export const incidentSummarySchema = z
  .string()
  .trim()
  .min(1, 'Summary is required')
  .max(SUMMARY_MAX, `Summary must be at most ${SUMMARY_MAX} characters`);

/** Optional note on a severity or status change (I9). */
export const noteSchema = z
  .string()
  .trim()
  .min(1)
  .max(NOTE_MAX, `Note must be at most ${NOTE_MAX} characters`);

/** 1-20 distinct service UUIDs (I2). */
export const serviceIdsSchema = z
  .array(z.string().uuid('Invalid service'))
  .min(1, 'Pick at least one service')
  .max(MAX_SERVICES_PER_INCIDENT, `Pick at most ${MAX_SERVICES_PER_INCIDENT} services`)
  .refine((ids) => new Set(ids).size === ids.length, 'Services must not repeat');

export const declareIncidentSchema = z.object({
  title: incidentTitleSchema,
  severity: severitySchema,
  summary: incidentSummarySchema,
  serviceIds: serviceIdsSchema,
});

export const changeSeveritySchema = z.object({
  severity: severitySchema,
  note: noteSchema.optional(),
});

export const changeStatusSchema = z.object({
  status: statusSchema,
  note: noteSchema.optional(),
});

/** `PATCH /incidents/:id`: at least one of `title`, `summary` (UC-5). */
export const updateIncidentSchema = z
  .object({
    title: incidentTitleSchema.optional(),
    summary: incidentSummarySchema.optional(),
  })
  .refine((v) => v.title !== undefined || v.summary !== undefined, {
    message: 'Provide title or summary',
  });

export const replaceServicesSchema = z.object({ serviceIds: serviceIdsSchema });

/** Repeated query params (`?status=A&status=B`) and single values both become arrays. */
function multi<T extends z.ZodTypeAny>(item: T) {
  return z.preprocess(
    (v) => (v === undefined ? undefined : Array.isArray(v) ? v : [v]),
    z.array(item).min(1).optional(),
  );
}

export const INCIDENT_SORTS = ['createdAt:desc', 'createdAt:asc'] as const;
export type IncidentSort = (typeof INCIDENT_SORTS)[number];

/** `GET /incidents` query (UC-6). */
export const incidentListQuerySchema = paginationQuerySchema.extend({
  status: multi(statusSchema),
  severity: multi(severitySchema),
  serviceId: multi(z.string().uuid()),
  sort: z.enum(INCIDENT_SORTS).default('createdAt:desc'),
});

/** `:ref` of `GET /incidents/:ref`: a UUID or a readable number (`INC-0042`, any case, optional leading zeros). */
export const incidentRefSchema = z
  .string()
  .max(40)
  .refine(
    (v) => {
      if (z.string().uuid().safeParse(v).success) return true;
      const m = /^inc-(\d+)$/i.exec(v);
      if (!m) return false;
      const seq = Number(m[1]);
      return Number.isSafeInteger(seq) && seq >= 1 && seq <= MAX_SEQ;
    },
    { message: 'Use an incident number such as INC-0042 or an incident id' },
  );

export const incidentRefParamSchema = z.object({ ref: incidentRefSchema });
export const incidentIdParamSchema = z.object({ id: z.string().uuid() });

export const serviceNameSchema = z
  .string()
  .trim()
  .min(1, 'Name is required')
  .max(SERVICE_NAME_MAX, `Name must be at most ${SERVICE_NAME_MAX} characters`);

const owningTeamSchema = z
  .string()
  .trim()
  .min(1, 'Owning team is required')
  .max(100, 'Owning team must be at most 100 characters');

const serviceDescriptionSchema = z
  .string()
  .trim()
  .max(SERVICE_DESCRIPTION_MAX, `Description must be at most ${SERVICE_DESCRIPTION_MAX} characters`);

export const createServiceSchema = z.object({
  name: serviceNameSchema,
  description: serviceDescriptionSchema.optional(),
  owningTeam: owningTeamSchema,
});

/** `PATCH /services/:id`: at least one field (UC-9). An empty `description` clears it. */
export const updateServiceSchema = z
  .object({
    name: serviceNameSchema.optional(),
    description: serviceDescriptionSchema.optional(),
    owningTeam: owningTeamSchema.optional(),
  })
  .refine((v) => v.name !== undefined || v.description !== undefined || v.owningTeam !== undefined, {
    message: 'Provide name, description or owningTeam',
  });

export const SERVICE_STATUS_FILTERS = ['ACTIVE', 'ARCHIVED', 'ALL'] as const;
export type ServiceStatusFilter = (typeof SERVICE_STATUS_FILTERS)[number];

/** `GET /services` query (UC-9). Default `ACTIVE`. */
export const serviceListQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().max(100).optional(),
  status: z.enum(SERVICE_STATUS_FILTERS).default('ACTIVE'),
});

export const serviceIdParamSchema = z.object({ id: z.string().uuid() });

export type DeclareIncidentInput = z.infer<typeof declareIncidentSchema>;
export type ChangeSeverityInput = z.infer<typeof changeSeveritySchema>;
export type ChangeStatusInput = z.infer<typeof changeStatusSchema>;
export type UpdateIncidentInput = z.infer<typeof updateIncidentSchema>;
export type ReplaceServicesInput = z.infer<typeof replaceServicesSchema>;
export type IncidentListQuery = z.infer<typeof incidentListQuerySchema>;
export type CreateServiceInput = z.infer<typeof createServiceSchema>;
export type UpdateServiceInput = z.infer<typeof updateServiceSchema>;
export type ServiceListQuery = z.infer<typeof serviceListQuerySchema>;
