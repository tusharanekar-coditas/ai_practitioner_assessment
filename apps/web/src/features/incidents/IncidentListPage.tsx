import {
  INCIDENT_SORTS,
  STATUS_LABELS,
  STATUS_ORDER,
  incidentListQuerySchema,
  type IncidentSort,
  type IncidentStatus,
  type Severity,
} from '@im/shared';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { useServices } from '@/features/services/useServices';
import { DEFAULT_INCIDENT_FILTERS, type IncidentFilters } from './api';
import { IncidentsTable } from './components/IncidentsTable';
import { useIncidents } from './hooks/useIncidents';

const SEVERITIES: Severity[] = ['SEV1', 'SEV2', 'SEV3', 'SEV4'];
const SORT_LABELS: Record<IncidentSort, string> = {
  'createdAt:desc': 'Newest first',
  'createdAt:asc': 'Oldest first',
};

/** Reads the filters from the URL query. Invalid values are ignored, so a hand-edited URL never breaks the page. */
export function filtersFromSearch(search: URLSearchParams): IncidentFilters {
  const raw = {
    status: search.getAll('status'),
    severity: search.getAll('severity'),
    serviceId: search.getAll('serviceId'),
    sort: search.get('sort') ?? undefined,
    page: search.get('page') ?? undefined,
    pageSize: undefined,
  };
  const parsed = incidentListQuerySchema.safeParse({
    ...raw,
    status: raw.status.length ? raw.status : undefined,
    severity: raw.severity.length ? raw.severity : undefined,
    serviceId: raw.serviceId.length ? raw.serviceId : undefined,
  });
  if (!parsed.success) return DEFAULT_INCIDENT_FILTERS;
  const q = parsed.data;
  return {
    status: q.status ?? [],
    severity: q.severity ?? [],
    serviceId: q.serviceId ?? [],
    sort: q.sort,
    page: q.page,
    pageSize: q.pageSize,
  };
}

function searchFromFilters(f: IncidentFilters): URLSearchParams {
  const params = new URLSearchParams();
  for (const s of f.status) params.append('status', s);
  for (const s of f.severity) params.append('severity', s);
  for (const id of f.serviceId) params.append('serviceId', id);
  if (f.sort !== DEFAULT_INCIDENT_FILTERS.sort) params.set('sort', f.sort);
  if (f.page > 1) params.set('page', String(f.page));
  return params;
}

function toggle<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

/** `/incidents`: table with filters (status, severity, service) and sort kept in the URL query (INC-7). */
export function IncidentListPage() {
  const [search, setSearch] = useSearchParams();
  const filters = filtersFromSearch(search);
  const incidents = useIncidents(filters);
  const services = useServices({ q: '', status: 'ALL', page: 1, pageSize: 100 });

  const update = (next: Partial<IncidentFilters>) =>
    setSearch(searchFromFilters({ ...filters, page: 1, ...next }));

  const totalPages = incidents.data
    ? Math.max(1, Math.ceil(incidents.data.total / incidents.data.pageSize))
    : 1;

  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Incidents</h1>

      <div className="flex flex-wrap items-start gap-6">
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-sm font-medium">Status</legend>
          {STATUS_ORDER.map((status: IncidentStatus) => (
            <label key={status} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={filters.status.includes(status)}
                onChange={() => update({ status: toggle(filters.status, status) })}
              />
              {STATUS_LABELS[status]}
            </label>
          ))}
        </fieldset>
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-sm font-medium">Severity</legend>
          {SEVERITIES.map((severity) => (
            <label key={severity} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={filters.severity.includes(severity)}
                onChange={() => update({ severity: toggle(filters.severity, severity) })}
              />
              {severity}
            </label>
          ))}
        </fieldset>
        <div className="flex w-56 flex-col gap-1.5">
          <Label htmlFor="incident-service">Service</Label>
          <Select
            id="incident-service"
            value={filters.serviceId[0] ?? ''}
            onChange={(e) => update({ serviceId: e.target.value ? [e.target.value] : [] })}
          >
            <option value="">All services</option>
            {services.data?.items.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
                {s.isActive ? '' : ' (archived)'}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex w-44 flex-col gap-1.5">
          <Label htmlFor="incident-sort">Sort</Label>
          <Select
            id="incident-sort"
            value={filters.sort}
            onChange={(e) => update({ sort: e.target.value as IncidentSort })}
          >
            {INCIDENT_SORTS.map((s) => (
              <option key={s} value={s}>
                {SORT_LABELS[s]}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {incidents.isError && (
        <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          Could not load incidents.{' '}
          <button className="underline" onClick={() => void incidents.refetch()}>
            Try again
          </button>
        </p>
      )}
      {incidents.isPending && <p className="py-8 text-center text-muted-foreground">Loading incidents…</p>}
      {incidents.data && (
        <>
          {incidents.data.items.length === 0 ? (
            <p className="py-8 text-center text-muted-foreground">No incidents match.</p>
          ) : (
            <IncidentsTable incidents={incidents.data.items} />
          )}
          <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
            <span>
              {incidents.data.total} {incidents.data.total === 1 ? 'incident' : 'incidents'} · Page{' '}
              {incidents.data.page} of {totalPages}
            </span>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={filters.page <= 1}
                onClick={() => update({ page: filters.page - 1 })}
              >
                Previous
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={filters.page >= totalPages}
                onClick={() => update({ page: filters.page + 1 })}
              >
                Next
              </Button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
