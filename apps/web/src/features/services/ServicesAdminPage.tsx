import { SERVICE_STATUS_FILTERS, type ServiceDetail, type ServiceStatusFilter } from '@im/shared';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { incidentErrorMessage } from '@/features/incidents/errors';
import { ServiceFormDialog } from './ServiceFormDialog';
import { useServiceMutations, useServices } from './useServices';

const STATE_LABELS: Record<ServiceStatusFilter, string> = {
  ACTIVE: 'Active',
  ARCHIVED: 'Archived',
  ALL: 'All',
};
const PAGE_SIZE = 20;

function useDebounced<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

type Dialogs = { type: 'none' } | { type: 'create' } | { type: 'edit'; service: ServiceDetail };

/** `/admin/services` (UC-9): search, filter by state, create, edit, archive and restore. There is no delete (OQ-5). */
export function ServicesAdminPage() {
  const { archive, restore } = useServiceMutations();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<ServiceStatusFilter>('ACTIVE');
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState<Dialogs>({ type: 'none' });
  const q = useDebounced(search, 250);
  const services = useServices({ q, status, page, pageSize: PAGE_SIZE });

  const totalPages = services.data ? Math.max(1, Math.ceil(services.data.total / services.data.pageSize)) : 1;
  const toggle = (service: ServiceDetail) => {
    const mutation = service.isActive ? archive : restore;
    mutation.mutate(
      { id: service.id },
      {
        onSuccess: () => toast.success(`${service.name} was ${service.isActive ? 'archived' : 'restored'}.`),
        onError: (err) => toast.error(incidentErrorMessage(err)),
      },
    );
  };

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">Services</h1>
        <Button onClick={() => setDialog({ type: 'create' })}>New service</Button>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div className="flex min-w-[12rem] flex-1 flex-col gap-1.5">
          <Label htmlFor="service-search">Search services</Label>
          <Input
            id="service-search"
            type="search"
            placeholder="Name"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <div className="flex w-40 flex-col gap-1.5">
          <Label htmlFor="service-state">State</Label>
          <Select
            id="service-state"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as ServiceStatusFilter);
              setPage(1);
            }}
          >
            {SERVICE_STATUS_FILTERS.map((s) => (
              <option key={s} value={s}>
                {STATE_LABELS[s]}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {services.isError && (
        <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          Could not load services.
        </p>
      )}
      {services.isPending && <p className="py-8 text-center text-muted-foreground">Loading services…</p>}
      {services.data &&
        (services.data.items.length === 0 ? (
          <p className="py-8 text-center text-muted-foreground">No services match.</p>
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Owning team</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead>State</TableHead>
                  <TableHead>
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {services.data.items.map((service) => (
                  <TableRow key={service.id} data-testid={`service-row-${service.id}`}>
                    <TableCell className="font-medium">{service.name}</TableCell>
                    <TableCell>{service.owningTeam}</TableCell>
                    <TableCell>{service.description ?? ''}</TableCell>
                    <TableCell>
                      <Badge variant={service.isActive ? 'secondary' : 'outline'}>
                        {service.isActive ? 'Active' : 'Archived'}
                      </Badge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right">
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Edit ${service.name}`}
                        onClick={() => setDialog({ type: 'edit', service })}
                      >
                        Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`${service.isActive ? 'Archive' : 'Restore'} ${service.name}`}
                        onClick={() => toggle(service)}
                      >
                        {service.isActive ? 'Archive' : 'Restore'}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
              <span>
                {services.data.total} {services.data.total === 1 ? 'service' : 'services'} · Page{' '}
                {services.data.page} of {totalPages}
              </span>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  Previous
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          </>
        ))}

      {dialog.type === 'create' && <ServiceFormDialog onClose={() => setDialog({ type: 'none' })} />}
      {dialog.type === 'edit' && (
        <ServiceFormDialog
          key={dialog.service.id}
          service={dialog.service}
          onClose={() => setDialog({ type: 'none' })}
        />
      )}
    </section>
  );
}
