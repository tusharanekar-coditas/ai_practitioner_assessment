import { formatIncidentNumber } from '@im/shared';
import type { IncidentStatus, Severity } from '@im/shared';
import type { Incident } from '@prisma/client';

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
