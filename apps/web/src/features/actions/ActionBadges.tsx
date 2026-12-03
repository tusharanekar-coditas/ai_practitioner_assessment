import type { ActionStatus } from '@im/shared';
import { isOverdue } from '@im/shared';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { ACTION_STATUS_LABELS } from './labels';
import { formatDueDate, localToday } from './localToday';

const STATUS_STYLES: Record<ActionStatus, string> = {
  OPEN: 'border-transparent bg-slate-100 text-slate-900',
  IN_PROGRESS: 'border-transparent bg-blue-100 text-blue-900',
  DONE: 'border-transparent bg-green-100 text-green-900',
  CANCELLED: 'border-transparent bg-slate-200 text-slate-600',
};

/** Action status as text plus colour. */
export function ActionStatusBadge({ status }: { status: ActionStatus }) {
  return <Badge className={cn(STATUS_STYLES[status])}>{ACTION_STATUS_LABELS[status]}</Badge>;
}

/**
 * Due date as a local calendar date (never shifted by timezone, NFR-6) with an "Overdue" badge when
 * `isOverdue(dueDate, status, localToday())` (ACT-6, UC-7). Nothing is shown without a due date.
 */
export function DueDate({
  dueDate,
  status,
  today = localToday(),
}: {
  dueDate: string | null;
  status: ActionStatus;
  today?: string;
}) {
  if (!dueDate) return <span className="text-muted-foreground">No due date</span>;
  return (
    <span className="flex flex-wrap items-center gap-2">
      <time dateTime={dueDate}>Due {formatDueDate(dueDate)}</time>
      {isOverdue(dueDate, status, today) && (
        <Badge className="border-transparent bg-red-100 text-red-900">Overdue</Badge>
      )}
    </span>
  );
}
