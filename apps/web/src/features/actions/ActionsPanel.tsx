import type { ActionItemView, ActionType, IncidentDetail } from '@im/shared';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useMe } from '@/features/auth/hooks/useMe';
import { useParticipants } from '@/features/people/hooks/useParticipants';
import { ActionFormDialog } from './ActionFormDialog';
import { ActionRow } from './ActionRow';
import { ActionStatusMenu } from './ActionStatusMenu';
import { useIncidentActions } from './hooks/useIncidentActions';
import { ACTION_TYPE_LABELS } from './labels';

const GROUPS: ActionType[] = ['MITIGATION', 'FOLLOW_UP'];
/** Roles that may create actions (AC-R2). Observers are read-only. */
const CREATOR_ROLES = ['COMMANDER', 'COMMS_LEAD', 'RESPONDER'];

/**
 * The Actions panel of the incident page (INC-8): Mitigation and Follow-up groups, each in the server's order.
 * Fills the `actions` slot. "Add action" shows for the IC, Comms Lead and Responders while the incident is not
 * closed. Each row shows a status menu and an Edit button only when the server's `permissions` allow them (the server
 * still decides). A closed incident shows a "read-only" note; follow-up status menus stay (spec section 10).
 */
export function ActionsPanel({ incident }: { incident: IncidentDetail }) {
  const actions = useIncidentActions(incident.id);
  const people = useParticipants(incident.id);
  const me = useMe().data;
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<ActionItemView | null>(null);

  const list: ActionItemView[] = actions.data ?? [];
  const isClosed = incident.status === 'CLOSED';
  // The viewer's own role comes from the participants list: there is no "my role" endpoint.
  const myRole = (people.data ?? []).find((p) => p.userId === me?.id)?.role ?? null;
  const canAdd = !isClosed && myRole !== null && CREATOR_ROLES.includes(myRole);

  return (
    <section aria-labelledby="actions-heading" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="actions-heading" className="text-lg font-semibold">
          Actions
        </h2>
        {canAdd && (
          <Button type="button" size="sm" onClick={() => setAdding(true)}>
            Add action
          </Button>
        )}
      </div>
      {isClosed && (
        <p className="text-sm text-muted-foreground">
          This incident is closed and read-only. Follow-up actions can still change status.
        </p>
      )}
      {actions.isPending && <p className="text-sm text-muted-foreground">Loading actions…</p>}
      {actions.isError && (
        <p role="alert" className="text-sm text-destructive">
          Could not load the actions of this incident.
        </p>
      )}
      {actions.isSuccess && list.length === 0 && (
        <p className="rounded-md border p-3 text-sm text-muted-foreground">No actions yet</p>
      )}
      {actions.isSuccess && list.length > 0 && (
        <div className="flex flex-col gap-4">
          {GROUPS.map((type) => {
            const items = list.filter((a) => a.type === type);
            return (
              <div key={type} className="flex min-w-0 flex-col gap-1">
                <h3 className="text-sm font-semibold text-muted-foreground">
                  {ACTION_TYPE_LABELS[type]} ({items.length})
                </h3>
                {items.length === 0 ? (
                  <p className="rounded-md border p-3 text-sm text-muted-foreground">None</p>
                ) : (
                  <ul className="flex flex-col divide-y rounded-md border">
                    {items.map((action) => (
                      <ActionRow
                        key={action.id}
                        action={action}
                        controls={
                          action.permissions.canChangeStatus || action.permissions.canEdit ? (
                            <>
                              {action.permissions.canChangeStatus && <ActionStatusMenu action={action} />}
                              {action.permissions.canEdit && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  aria-label={`Edit ${action.title}`}
                                  onClick={() => setEditing(action)}
                                >
                                  Edit
                                </Button>
                              )}
                            </>
                          ) : undefined
                        }
                      />
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      )}
      {adding && <ActionFormDialog mode="create" incidentId={incident.id} onClose={() => setAdding(false)} />}
      {editing && (
        <ActionFormDialog
          mode="edit"
          action={editing}
          incidentId={incident.id}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  );
}
