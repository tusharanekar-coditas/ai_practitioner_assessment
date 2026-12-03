import { formatTimelineEntry } from '@im/shared';
import { useTimeline } from './useTimeline';

/**
 * Read-only timeline of an incident (early part of `timeline-postmortem`, TL-4): local time, who (or "System") and
 * the one-line text from the shared formatter. The postmortem build replaces it with notes and filters.
 */
export function TimelineList({ incidentId }: { incidentId: string }) {
  const timeline = useTimeline(incidentId, 'asc');

  return (
    <section aria-labelledby="timeline-heading" className="flex flex-col gap-2">
      <h2 id="timeline-heading" className="text-lg font-semibold">
        Timeline
      </h2>
      {timeline.isPending && <p className="text-sm text-muted-foreground">Loading timeline…</p>}
      {timeline.isError && (
        <p role="alert" className="text-sm text-destructive">
          Could not load the timeline.
        </p>
      )}
      {timeline.data &&
        (timeline.data.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing recorded yet.</p>
        ) : (
          <ol className="flex flex-col divide-y rounded-md border">
            {timeline.data.items.map((entry) => (
              <li key={entry.id} className="flex flex-col gap-0.5 p-3 text-sm sm:flex-row sm:gap-4">
                <time className="whitespace-nowrap text-muted-foreground" dateTime={entry.occurredAt}>
                  {new Date(entry.occurredAt).toLocaleString()}
                </time>
                <span className="whitespace-nowrap font-medium">{entry.actor?.name ?? 'System'}</span>
                <span>{formatTimelineEntry(entry)}</span>
              </li>
            ))}
          </ol>
        ))}
    </section>
  );
}
