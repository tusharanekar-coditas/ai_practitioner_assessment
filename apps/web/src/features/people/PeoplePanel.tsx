import type { IncidentDetail } from '@im/shared';
import { useMe } from '@/features/auth/hooks/useMe';
import { groupParticipants } from './groupParticipants';
import { useParticipants } from './hooks/useParticipants';
import { ParticipantRow } from './ParticipantRow';
import { SelfControls } from './SelfControls';

/**
 * The People panel of the incident page (PPL-6, INC-8): participants grouped in role order, empty groups showing
 * "None". Fills the `people` slot. A closed incident shows it read-only (PE-R5); the controls for open incidents are
 * added by the self, IC and hand-off tasks (T-2.3 to T-2.5).
 */
export function PeoplePanel({ incident }: { incident: IncidentDetail }) {
  const people = useParticipants(incident.id);
  const me = useMe().data;
  const isClosed = incident.status === 'CLOSED';
  // The viewer's own role comes from the participants list (UC-8): there is no "my role" endpoint.
  const myRole = people.data?.find((p) => p.userId === me?.id)?.role ?? null;
  const canAct = !isClosed && people.isSuccess && me !== undefined;

  return (
    <section aria-labelledby="people-heading" className="flex flex-col gap-3">
      <h2 id="people-heading" className="text-lg font-semibold">
        People
      </h2>
      {people.isPending && <p className="text-sm text-muted-foreground">Loading people…</p>}
      {people.isError && (
        <p role="alert" className="text-sm text-destructive">
          Could not load the people on this incident.
        </p>
      )}
      {canAct && me && <SelfControls incidentId={incident.id} userId={me.id} myRole={myRole} />}
      {people.data && (
        <div className="grid gap-4 md:grid-cols-2">
          {groupParticipants(people.data).map((group) => (
            <div key={group.role} className="flex min-w-0 flex-col gap-1">
              <h3 className="text-sm font-semibold text-muted-foreground">{group.heading}</h3>
              {group.isEmpty ? (
                <p className="rounded-md border p-3 text-sm text-muted-foreground">None</p>
              ) : (
                <ul className="flex flex-col divide-y rounded-md border">
                  {group.participants.map((p) => (
                    <ParticipantRow key={p.userId} participant={p} />
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
