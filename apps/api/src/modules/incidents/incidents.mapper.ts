import type {
  IncidentDetail,
  IncidentRole,
  IncidentStatus,
  IncidentSummary,
  ServiceRef,
  Severity,
  UserSummary,
} from '@im/shared';
import { formatIncidentNumber, isActiveStatus } from '@im/shared';
import type { Incident, Service } from '@prisma/client';
import { viewerPermissions } from './incidents.domain';

/**
 * The slim incident other modules read through `incidentService.getIncidentOrThrow` / `lockForUpdate`
 * (spec section 11.1). `number` is the readable form (`INC-0042`). Times are `Date`s.
 */
export interface IncidentCore {
  id: string;
  number: string;
  title: string;
  severity: Severity;
  status: IncidentStatus;
  createdAt: Date;
  resolvedAt: Date | null;
  closedAt: Date | null;
}

export function toIncidentCore(row: Incident): IncidentCore {
  return {
    id: row.id,
    number: formatIncidentNumber(row.seq),
    title: row.title,
    severity: row.severity,
    status: row.status,
    createdAt: row.createdAt,
    resolvedAt: row.resolvedAt,
    closedAt: row.closedAt,
  };
}

/** An incident row with its linked services loaded (`include: { services: { include: { service: true } } }`). */
export type IncidentRow = Incident & { services: { service: Service }[] };

/** `{ id, name, isActive }` for the incident views; archived services keep `isActive: false` (spec section 5.6). */
export function toServiceRef(service: Service): ServiceRef {
  return { id: service.id, name: service.name, isActive: service.isActive };
}

/** Services of a row, ordered by name ignoring case, so every view lists them the same way. */
export function serviceRefsOf(row: IncidentRow): ServiceRef[] {
  return row.services
    .map((link) => toServiceRef(link.service))
    .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.id.localeCompare(b.id));
}

/** Row to the list item (`IncidentSummary`). `commander` comes from `participantService` (one batch for lists). */
export function toIncidentSummary(row: IncidentRow, commander: UserSummary): IncidentSummary {
  return {
    id: row.id,
    number: formatIncidentNumber(row.seq),
    title: row.title,
    severity: row.severity,
    status: row.status,
    isActive: isActiveStatus(row.status),
    services: serviceRefsOf(row),
    commander,
    createdAt: row.createdAt.toISOString(),
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    closedAt: row.closedAt?.toISOString() ?? null,
  };
}

/** Row to the detail page shape. `viewer` follows the caller's incident role (spec section 5.6). */
export function toIncidentDetail(
  row: IncidentRow,
  parts: { commander: UserSummary; declaredBy: UserSummary; role: IncidentRole | null },
): IncidentDetail {
  return {
    ...toIncidentSummary(row, parts.commander),
    summary: row.summary,
    declaredBy: parts.declaredBy,
    updatedAt: row.updatedAt.toISOString(),
    viewer: viewerPermissions(parts.role, row.status),
  };
}

/** Incident as the stakeholder status view reads it (`incidentService.listForStatusView`, spec section 11.1). */
export interface StatusViewIncident {
  id: string;
  number: string;
  title: string;
  severity: Severity;
  status: IncidentStatus;
  createdAt: Date;
  resolvedAt: Date | null;
  services: { id: string; name: string }[];
}

export function toStatusViewIncident(row: IncidentRow): StatusViewIncident {
  return {
    id: row.id,
    number: formatIncidentNumber(row.seq),
    title: row.title,
    severity: row.severity,
    status: row.status,
    createdAt: row.createdAt,
    resolvedAt: row.resolvedAt,
    services: serviceRefsOf(row).map((s) => ({ id: s.id, name: s.name })),
  };
}
