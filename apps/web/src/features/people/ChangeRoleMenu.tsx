import type { ParticipantView } from '@im/shared';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { peopleErrorMessage } from './errorMessages';
import { useChangeRole } from './hooks/useParticipantMutations';

type AssignableRole = 'COMMS_LEAD' | 'RESPONDER' | 'OBSERVER';

const LABELS: Record<AssignableRole, string> = {
  COMMS_LEAD: 'Comms Lead',
  RESPONDER: 'Responder',
  OBSERVER: 'Observer',
};

/**
 * IC changes another participant's role (UC-3). Commander is not offered (use Hand off). Comms Lead is disabled while
 * someone else holds it (PE-R2). Shown inside the row menu.
 */
export function ChangeRoleMenu({
  incidentId,
  participant,
  commsLeadTaken,
  onDone,
}: {
  incidentId: string;
  participant: ParticipantView;
  /** Someone other than this participant holds Comms Lead. */
  commsLeadTaken: boolean;
  onDone: () => void;
}) {
  const change = useChangeRole(incidentId);
  const options = (Object.keys(LABELS) as AssignableRole[]).filter((r) => r !== participant.role);
  const [role, setRole] = useState<AssignableRole>(
    options.find((r) => !(r === 'COMMS_LEAD' && commsLeadTaken)) ?? options[0]!,
  );
  const selectId = useId();

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Label htmlFor={selectId} className="sr-only">
        New role for {participant.name}
      </Label>
      <Select
        id={selectId}
        className="w-44"
        value={role}
        onChange={(e) => setRole(e.target.value as AssignableRole)}
      >
        {options.map((r) => (
          <option key={r} value={r} disabled={r === 'COMMS_LEAD' && commsLeadTaken}>
            {LABELS[r]}
            {r === 'COMMS_LEAD' && commsLeadTaken ? ' (taken)' : ''}
          </option>
        ))}
      </Select>
      <Button
        type="button"
        size="sm"
        disabled={change.isPending}
        onClick={() => change.mutate({ userId: participant.userId, role }, { onSuccess: onDone })}
      >
        Save role
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={onDone}>
        Cancel
      </Button>
      {change.isError && (
        <p role="alert" className="w-full text-sm text-destructive">
          {peopleErrorMessage(change.error)}
        </p>
      )}
    </div>
  );
}
