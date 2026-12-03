import type { IncidentDetail } from '@im/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Duration } from '../components/Duration';
import { SeverityBadge } from '../components/SeverityBadge';
import { StatusBadge } from '../components/StatusBadge';
import { incidentErrorMessage, shouldRefetchAfter } from '../errors';
import { incidentKeys } from '../hooks/keys';
import { ApiError } from '@/lib/api';
import { SeverityControl } from './SeverityControl';
import { StatusControl } from './StatusControl';

/**
 * Header of the detail page (spec section 9.1): number, title, severity, status, IC and a live duration. The
 * severity and status controls show only when the server says the viewer may use them. Failed changes show a message
 * (with a link to the postmortem for `POSTMORTEM_REQUIRED`) and refetch the incident when its data is probably stale.
 */
export function IncidentHeader({ incident }: { incident: IncidentDetail }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<unknown>(null);

  const onError = (err: unknown) => {
    setError(err);
    toast.error(incidentErrorMessage(err));
    if (shouldRefetchAfter(err)) {
      void queryClient.invalidateQueries({ queryKey: incidentKeys.detail(incident.number) });
      void queryClient.invalidateQueries({ queryKey: incidentKeys.timelineAll(incident.id) });
    }
  };
  const { viewer } = incident;

  return (
    <header className="flex flex-col gap-3" data-testid="incident-header">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-sm text-muted-foreground">{incident.number}</span>
        <SeverityBadge severity={incident.severity} />
        <StatusBadge status={incident.status} />
      </div>
      <h1 className="text-2xl font-semibold">{incident.title}</h1>
      <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
        <div className="flex gap-1">
          <dt className="text-muted-foreground">Incident Commander:</dt>
          <dd>{incident.commander.name}</dd>
        </div>
        <div className="flex gap-1">
          <dt className="text-muted-foreground">Duration:</dt>
          <dd>
            <Duration createdAt={incident.createdAt} resolvedAt={incident.resolvedAt} />
          </dd>
        </div>
      </dl>

      {error !== null && (
        <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          {incidentErrorMessage(error)}{' '}
          {error instanceof ApiError && error.code === 'POSTMORTEM_REQUIRED' && (
            <Link className="underline" to={`/incidents/${incident.number}/postmortem`}>
              Go to the postmortem
            </Link>
          )}
        </p>
      )}

      {viewer.canChangeSeverity && (
        <SeverityControl key={incident.severity} incident={incident} onError={onError} />
      )}
      {viewer.canChangeStatus && <StatusControl incident={incident} onError={onError} />}
    </header>
  );
}
