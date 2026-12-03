import type { ParticipantView } from '@im/shared';
import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';

/**
 * One person in the People panel: name, a "deactivated" badge when the account is off (P9), and when they got their
 * current role, in the browser's local time (NFR-6). `actions` is the row menu, shown only to the IC (T-2.4).
 */
export function ParticipantRow({
  participant,
  actions,
}: {
  participant: ParticipantView;
  actions?: ReactNode;
}) {
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 p-3 text-sm">
      <span className="min-w-0 break-words font-medium">{participant.name}</span>
      {!participant.isActive && <Badge variant="outline">deactivated</Badge>}
      <time className="text-muted-foreground" dateTime={participant.roleSince}>
        since {new Date(participant.roleSince).toLocaleString()}
      </time>
      {actions && <span className="ml-auto flex flex-wrap items-center gap-2">{actions}</span>}
    </li>
  );
}
