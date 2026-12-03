import type { ActionItemView } from '@im/shared';
import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { ActionStatusBadge, DueDate } from './ActionBadges';

/**
 * One action in the Actions panel: title, status badge, owner (with an "inactive" badge when the account is off,
 * UC-9), due date with the "Overdue" badge, and a "from postmortem" marker for postmortem follow-ups (PM-3).
 * `controls` is the status menu and Edit button; the panel passes them only when the server's `permissions` allow.
 */
export function ActionRow({ action, controls }: { action: ActionItemView; controls?: ReactNode }) {
  return (
    <li className="flex flex-col gap-1 p-3 text-sm sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3">
      <span className="min-w-0 break-words font-medium sm:basis-1/3">{action.title}</span>
      <span className="flex flex-wrap items-center gap-2">
        <ActionStatusBadge status={action.status} />
        {action.postmortemId && <Badge variant="outline">from postmortem</Badge>}
      </span>
      <span className="flex flex-wrap items-center gap-2 text-muted-foreground">
        <span>Owner: {action.owner.name}</span>
        {!action.owner.isActive && <Badge variant="outline">inactive</Badge>}
      </span>
      <DueDate dueDate={action.dueDate} status={action.status} />
      {controls && <span className="flex flex-wrap items-center gap-2 sm:ml-auto">{controls}</span>}
    </li>
  );
}
