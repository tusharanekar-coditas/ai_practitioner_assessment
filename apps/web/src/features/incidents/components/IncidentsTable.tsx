import type { IncidentSummary } from '@im/shared';
import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Duration } from './Duration';
import { SeverityBadge } from './SeverityBadge';
import { StatusBadge } from './StatusBadge';

/** Shown in the viewer's local time zone (NFR-6). */
export function formatLocalTime(iso: string): string {
  return new Date(iso).toLocaleString();
}

/** Incident table shared by the dashboard and the list page (INC-7). Archived services carry a tag. */
export function IncidentsTable({ incidents }: { incidents: IncidentSummary[] }) {
  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Number</TableHead>
            <TableHead>Title</TableHead>
            <TableHead>Severity</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Services</TableHead>
            <TableHead>Commander</TableHead>
            <TableHead>Created</TableHead>
            <TableHead>Duration</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {incidents.map((incident) => (
            <TableRow key={incident.id} data-testid={`incident-row-${incident.number}`}>
              <TableCell className="whitespace-nowrap font-medium">
                <Link className="underline" to={`/incidents/${incident.number}`}>
                  {incident.number}
                </Link>
              </TableCell>
              <TableCell>{incident.title}</TableCell>
              <TableCell>
                <SeverityBadge severity={incident.severity} />
              </TableCell>
              <TableCell>
                <StatusBadge status={incident.status} />
              </TableCell>
              <TableCell>
                <ul className="flex flex-wrap gap-1">
                  {incident.services.map((s) => (
                    <li key={s.id}>
                      <Badge variant="outline">
                        {s.name}
                        {!s.isActive && <span className="ml-1 text-muted-foreground">(archived)</span>}
                      </Badge>
                    </li>
                  ))}
                </ul>
              </TableCell>
              <TableCell>{incident.commander.name}</TableCell>
              <TableCell className="whitespace-nowrap">{formatLocalTime(incident.createdAt)}</TableCell>
              <TableCell className="whitespace-nowrap">
                <Duration createdAt={incident.createdAt} resolvedAt={incident.resolvedAt} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
