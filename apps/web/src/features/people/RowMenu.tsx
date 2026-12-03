import type { ParticipantView } from '@im/shared';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ChangeRoleMenu } from './ChangeRoleMenu';
import { RemoveConfirm } from './RemoveConfirm';

type Mode = 'closed' | 'menu' | 'role' | 'remove';

/**
 * The IC's menu on one participant row (spec section 8): Change role, Make Commander, Remove. Not shown on the IC's
 * own row (they hand off instead, PE-R8). A deactivated person can only be removed (P9). "Make Commander" appears
 * when the panel provides `onMakeCommander` (it opens the hand-off dialog).
 */
export function RowMenu({
  incidentId,
  participant,
  commsLeadTaken,
  onMakeCommander,
}: {
  incidentId: string;
  participant: ParticipantView;
  /** Someone other than this participant holds Comms Lead. */
  commsLeadTaken: boolean;
  onMakeCommander?: (participant: ParticipantView) => void;
}) {
  const [mode, setMode] = useState<Mode>('closed');
  const close = () => setMode('closed');

  if (mode === 'role') {
    return (
      <ChangeRoleMenu
        incidentId={incidentId}
        participant={participant}
        commsLeadTaken={commsLeadTaken}
        onDone={close}
      />
    );
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-haspopup="menu"
        aria-expanded={mode === 'menu'}
        aria-label={`Manage ${participant.name}`}
        onClick={() => setMode(mode === 'menu' ? 'closed' : 'menu')}
      >
        Manage
      </Button>
      {mode === 'menu' && (
        <div role="menu" aria-label={`Actions for ${participant.name}`} className="flex flex-wrap gap-2">
          {participant.isActive && (
            <Button type="button" role="menuitem" variant="ghost" size="sm" onClick={() => setMode('role')}>
              Change role
            </Button>
          )}
          {participant.isActive && onMakeCommander && (
            <Button
              type="button"
              role="menuitem"
              variant="ghost"
              size="sm"
              onClick={() => {
                close();
                onMakeCommander(participant);
              }}
            >
              Make Commander
            </Button>
          )}
          <Button type="button" role="menuitem" variant="ghost" size="sm" onClick={() => setMode('remove')}>
            Remove
          </Button>
        </div>
      )}
      {mode === 'remove' && (
        <RemoveConfirm incidentId={incidentId} participant={participant} onClose={close} />
      )}
    </>
  );
}
