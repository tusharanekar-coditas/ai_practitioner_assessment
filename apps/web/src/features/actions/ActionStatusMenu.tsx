import type { ActionItemView } from '@im/shared';
import { allowedNextActionStatuses } from '@im/shared';
import { useId } from 'react';
import { Select } from '@/components/ui/select';
import { actionErrorMessage } from './errorMessages';
import { refOf, useChangeActionStatus } from './hooks/useActionMutations';
import { ACTION_STATUS_LABELS } from './labels';

/**
 * Status menu of one action (UC-2): offers only the statuses `allowedNextActionStatuses` lists for the current one
 * (a Done action can only be reopened). The parent shows it only when `permissions.canChangeStatus`; the server still
 * decides, and a refused change shows its message here and refreshes the lists.
 */
export function ActionStatusMenu({ action }: { action: ActionItemView }) {
  const change = useChangeActionStatus();
  const id = useId();
  const next = allowedNextActionStatuses(action.status);

  return (
    <span className="flex flex-col gap-1">
      <label htmlFor={id} className="sr-only">
        Change status of {action.title}
      </label>
      <Select
        id={id}
        className="h-8 w-auto"
        value=""
        disabled={change.isPending}
        onChange={(e) => {
          const status = e.target.value as ActionItemView['status'];
          if (status) change.mutate({ action: refOf(action), status });
        }}
      >
        <option value="">Change status…</option>
        {next.map((status) => (
          <option key={status} value={status}>
            {action.status === 'DONE' || action.status === 'CANCELLED'
              ? 'Reopen'
              : ACTION_STATUS_LABELS[status]}
          </option>
        ))}
      </Select>
      {change.isError && (
        <span role="alert" className="text-xs text-destructive">
          {actionErrorMessage(change.error)}
        </span>
      )}
    </span>
  );
}
