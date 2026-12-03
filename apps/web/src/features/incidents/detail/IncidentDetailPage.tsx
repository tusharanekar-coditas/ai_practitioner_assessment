import { useParams } from 'react-router-dom';
import { ApiError } from '@/lib/api';
import { useIncident } from '../hooks/useIncident';
import { IncidentSlot } from '../slots';
import { TimelineList } from '@/features/timeline/TimelineList';
import { IncidentHeader } from './IncidentHeader';
import { ServicesPanel } from './ServicesPanel';
import { SummaryPanel } from './SummaryPanel';

/** Shown in the `people` slot until the `people` module registers its panel: only the IC (spec section 9.1). */
function PeopleFallback({ commanderName }: { commanderName: string }) {
  return (
    <section aria-labelledby="people-heading" className="flex flex-col gap-1">
      <h2 id="people-heading" className="text-lg font-semibold">
        People
      </h2>
      <p className="text-sm">Incident Commander: {commanderName}</p>
    </section>
  );
}

/**
 * `/incidents/:number`: the incident page. This module renders the header, summary, services and the default timeline;
 * `people`, `actions`, `updates` and `postmortem` are slots that later modules fill (plan P9).
 */
export function IncidentDetailPage() {
  const { number = '' } = useParams();
  const query = useIncident(number);

  if (query.isPending) return <p className="py-8 text-center text-muted-foreground">Loading incident…</p>;
  if (query.isError) {
    const notFound =
      query.error instanceof ApiError && (query.error.status === 404 || query.error.status === 400);
    return (
      <section role="alert">
        <h1 className="text-2xl font-semibold">
          {notFound ? 'Incident not found' : 'Could not load the incident'}
        </h1>
        <p className="mt-2 text-muted-foreground">
          {notFound ? `There is no incident ${number}.` : 'Something went wrong. Please try again.'}
        </p>
      </section>
    );
  }

  const incident = query.data;
  return (
    <article className="flex flex-col gap-6">
      {incident.status === 'CLOSED' && (
        <p role="status" className="rounded-md bg-muted p-3 text-sm font-medium">
          Closed, read-only. This incident can no longer be changed.
        </p>
      )}
      <IncidentHeader incident={incident} />
      <SummaryPanel key={incident.updatedAt} incident={incident} />
      <ServicesPanel incident={incident} />
      <IncidentSlot
        name="people"
        incident={incident}
        fallback={<PeopleFallback commanderName={incident.commander.name} />}
      />
      <IncidentSlot name="actions" incident={incident} />
      <IncidentSlot name="updates" incident={incident} />
      <IncidentSlot name="postmortem" incident={incident} />
      <IncidentSlot
        name="timeline"
        incident={incident}
        fallback={<TimelineList incidentId={incident.id} />}
      />
    </article>
  );
}
