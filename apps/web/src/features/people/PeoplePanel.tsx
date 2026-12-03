import type { IncidentDetail } from '@im/shared';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useMe } from '@/features/auth/hooks/useMe';
import { AddPersonDialog } from './AddPersonDialog';
import { groupParticipants } from './groupParticipants';
import { useParticipants } from './hooks/useParticipants';
import { ParticipantRow } from './ParticipantRow';
import { RowMenu } from './RowMenu';
import { SelfControls } from './SelfControls';

/**
 * The People panel of the incident page (PPL-6, INC-8): participants grouped in role order, empty groups showing
 * "None". Fills the `people` slot. A closed incident shows it read-only (PE-R5). On an open incident each viewer gets
 * the controls their role allows: their own (join, switch, step down, leave) and, for the IC, add / change role /
 * remove. The server decides; the buttons only hide what it would refuse.
 */
export function PeoplePanel({ incident }: { incident: IncidentDetail }) {
  const people = useParticipants(incident.id);
  const me = useMe().data;
  const [adding, setAdding] = useState(false);

  const list = people.data ?? [];
  const isClosed = incident.status === 'CLOSED';
  // The viewer's own role comes from the participants list (UC-8): there is no "my role" endpoint.
  const myRole = list.find((p) => p.userId === me?.id)?.role ?? null;
  const canAct = !isClosed && people.isSuccess && me !== undefined;
  const isIC = canAct && myRole === 'COMMANDER';
  const commsLead = list.find((p) => p.role === 'COMMS_LEAD');

  return (
    <section aria-labelledby="people-heading" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="people-heading" className="text-lg font-semibold">
          People
        </h2>
        {isIC && (
          <Button type="button" size="sm" onClick={() => setAdding(true)}>
            Add person
          </Button>
        )}
      </div>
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
                    <ParticipantRow
                      key={p.userId}
                      participant={p}
                      actions={
                        isIC && p.role !== 'COMMANDER' ? (
                          <RowMenu
                            incidentId={incident.id}
                            participant={p}
                            commsLeadTaken={commsLead !== undefined && commsLead.userId !== p.userId}
                          />
                        ) : undefined
                      }
                    />
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}
      {adding && (
        <AddPersonDialog
          incidentId={incident.id}
          commsLeadTaken={commsLead !== undefined}
          participantIds={list.map((p) => p.userId)}
          onClose={() => setAdding(false)}
        />
      )}
    </section>
  );
}
