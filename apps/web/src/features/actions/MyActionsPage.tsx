import type { ActionStatus, ActionType } from '@im/shared';
import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Label } from '@/components/ui/label';
import { StatusBadge } from '@/features/incidents/components/StatusBadge';
import { ActionStatusBadge, DueDate } from './ActionBadges';
import { ActionStatusMenu } from './ActionStatusMenu';
import type { MyActionFilters } from './api';
import { DEFAULT_MY_FILTERS } from './api';
import { useMyActions } from './hooks/useMyActions';
import { ACTION_STATUS_LABELS, ACTION_TYPE_LABELS } from './labels';

/** The status filter choices: the default pair, every status, or one status. */
const STATUS_CHOICES: { value: string; label: string; status: MyActionFilters['status'] }[] = [
  { value: 'OPEN_PROGRESS', label: 'Open and in progress', status: ['OPEN', 'IN_PROGRESS'] },
  { value: 'ALL', label: 'All', status: 'ALL' },
  ...(['OPEN', 'IN_PROGRESS', 'DONE', 'CANCELLED'] as ActionStatus[]).map((s) => ({
    value: s,
    label: ACTION_STATUS_LABELS[s],
    status: [s] as ActionStatus[],
  })),
];

/**
 * "My actions" (ACT-5, UC-6): the actions the viewer owns across incidents, Closed ones included. Filters: status
 * (default Open and in progress), type, "Overdue only" (sends `dueBefore` = the viewer's local today). Sort: due date
 * (default), created, updated. The status can be changed in place; rows of a Closed incident are read-only except
 * follow-up status (the server's `permissions` say which). Not live: it refetches on focus and on navigation.
 */
export function MyActionsPage() {
  const [filters, setFilters] = useState<MyActionFilters>(DEFAULT_MY_FILTERS);
  const [statusChoice, setStatusChoice] = useState('OPEN_PROGRESS');
  const actions = useMyActions(filters);
  const ids = { status: useId(), type: useId(), overdue: useId(), sort: useId(), order: useId() };
  const set = (patch: Partial<MyActionFilters>) => setFilters((f) => ({ ...f, ...patch }));
  const list = actions.data ?? [];

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">My actions</h1>
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex flex-col gap-1">
          <Label htmlFor={ids.status}>Status</Label>
          <Select
            id={ids.status}
            className="w-48"
            value={statusChoice}
            onChange={(e) => {
              setStatusChoice(e.target.value);
              set({ status: STATUS_CHOICES.find((c) => c.value === e.target.value)!.status });
            }}
          >
            {STATUS_CHOICES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor={ids.type}>Type</Label>
          <Select
            id={ids.type}
            className="w-40"
            value={filters.type ?? ''}
            onChange={(e) => set({ type: (e.target.value || undefined) as ActionType | undefined })}
          >
            <option value="">All types</option>
            <option value="MITIGATION">{ACTION_TYPE_LABELS.MITIGATION}</option>
            <option value="FOLLOW_UP">{ACTION_TYPE_LABELS.FOLLOW_UP}</option>
          </Select>
        </div>
        <div className="flex items-center gap-2 pb-2">
          <input
            id={ids.overdue}
            type="checkbox"
            checked={filters.overdueOnly}
            onChange={(e) => set({ overdueOnly: e.target.checked })}
          />
          <Label htmlFor={ids.overdue}>Overdue only</Label>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor={ids.sort}>Sort by</Label>
          <Select
            id={ids.sort}
            className="w-40"
            value={filters.sort}
            onChange={(e) => set({ sort: e.target.value as MyActionFilters['sort'] })}
          >
            <option value="dueDate">Due date</option>
            <option value="createdAt">Created</option>
            <option value="updatedAt">Updated</option>
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor={ids.order}>Order</Label>
          <Select
            id={ids.order}
            className="w-36"
            value={filters.order}
            onChange={(e) => set({ order: e.target.value as MyActionFilters['order'] })}
          >
            <option value="asc">Ascending</option>
            <option value="desc">Descending</option>
          </Select>
        </div>
      </div>

      {actions.isPending && <p className="text-sm text-muted-foreground">Loading your actions…</p>}
      {actions.isError && (
        <p role="alert" className="text-sm text-destructive">
          Could not load your actions.
        </p>
      )}
      {actions.isSuccess && list.length === 0 && (
        <p className="rounded-md border p-4 text-sm text-muted-foreground">Nothing assigned to you</p>
      )}
      {actions.isSuccess && list.length > 0 && (
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Action</TableHead>
                <TableHead>Incident</TableHead>
                <TableHead>Incident status</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Due</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.map((action) => (
                <TableRow key={action.id}>
                  <TableCell className="min-w-40 whitespace-normal break-words font-medium">
                    {action.title}
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    <Link className="underline" to={`/incidents/${action.incident.number}`}>
                      {action.incident.number}
                    </Link>{' '}
                    <span className="text-muted-foreground">{action.incident.title}</span>
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={action.incident.status} />
                  </TableCell>
                  <TableCell>{ACTION_TYPE_LABELS[action.type]}</TableCell>
                  <TableCell>
                    <span className="flex flex-col items-start gap-1">
                      <ActionStatusBadge status={action.status} />
                      {action.permissions.canChangeStatus ? (
                        <ActionStatusMenu action={action} />
                      ) : (
                        action.incident.status === 'CLOSED' && <Badge variant="outline">read-only</Badge>
                      )}
                    </span>
                  </TableCell>
                  <TableCell>
                    <DueDate dueDate={action.dueDate} status={action.status} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
