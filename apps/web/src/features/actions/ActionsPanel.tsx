import type { ActionItemView, ActionType, IncidentDetail } from '@im/shared';
import { ActionRow } from './ActionRow';
import { useIncidentActions } from './hooks/useIncidentActions';
import { ACTION_TYPE_LABELS } from './labels';

const GROUPS: ActionType[] = ['MITIGATION', 'FOLLOW_UP'];

/**
 * The Actions panel of the incident page (INC-8): Mitigation and Follow-up groups, each in the server's order.
 * Fills the `actions` slot. A closed incident shows a "read-only" note (spec section 10). Controls are added in T-3.3.
 */
export function ActionsPanel({ incident }: { incident: IncidentDetail }) {
  const actions = useIncidentActions(incident.id);
  const list: ActionItemView[] = actions.data ?? [];
  const isClosed = incident.status === 'CLOSED';

  return (
    <section aria-labelledby="actions-heading" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="actions-heading" className="text-lg font-semibold">
          Actions
        </h2>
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
                      <ActionRow key={action.id} action={action} />
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
