import { ACTIVE_STATUSES, type Severity } from '@im/shared';
import { Link } from 'react-router-dom';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { DEFAULT_INCIDENT_FILTERS } from './api';
import { IncidentsTable } from './components/IncidentsTable';
import { useIncidentStats } from './hooks/useIncidentStats';
import { useIncidents } from './hooks/useIncidents';

const SEVERITIES: Severity[] = ['SEV1', 'SEV2', 'SEV3', 'SEV4'];
const ACTIVE_FILTERS = { ...DEFAULT_INCIDENT_FILTERS, status: [...ACTIVE_STATUSES], pageSize: 20 };

function Tile({ label, value }: { label: string; value: number }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-3xl font-semibold" aria-label={`${label}: ${value}`}>
          {value}
        </p>
      </CardContent>
    </Card>
  );
}

/** `/`: counts of active incidents by severity, resolved ones awaiting close, and the active list (INC-10). */
export function DashboardPage() {
  const stats = useIncidentStats();
  const active = useIncidents(ACTIVE_FILTERS);

  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">Dashboard</h1>
        <Link to="/incidents/new" className={cn(buttonVariants())}>
          Declare incident
        </Link>
      </div>

      {stats.isError && (
        <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          Could not load the counts.
        </p>
      )}
      {stats.data && (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
          {SEVERITIES.map((s) => (
            <Tile key={s} label={`Active ${s}`} value={stats.data.active[s]} />
          ))}
          <Tile label="Resolved, awaiting close" value={stats.data.resolvedAwaitingClose} />
        </div>
      )}

      <div className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">Active incidents</h2>
        {active.isError && (
          <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
            Could not load incidents.
          </p>
        )}
        {active.isPending && <p className="text-muted-foreground">Loading incidents…</p>}
        {active.data &&
          (active.data.items.length === 0 ? (
            <p className="py-6 text-center text-muted-foreground">No active incidents.</p>
          ) : (
            <IncidentsTable incidents={active.data.items} />
          ))}
      </div>
    </section>
  );
}
