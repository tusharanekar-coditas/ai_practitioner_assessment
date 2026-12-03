import { useId } from 'react';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';

export type FormerRole = 'RESPONDER' | 'OBSERVER' | 'COMMS_LEAD';

/**
 * "Your role afterwards" choice of the hand-off and reassign dialogs (OQ-2). Responder is the default. Comms Lead is
 * disabled while someone other than the new Commander holds it (PE-R9): the new Commander's own Comms Lead slot
 * is freed by the hand-off, so then it stays enabled.
 */
export function FormerRoleSelect({
  value,
  onChange,
  commsLeadTaken,
  label = 'Role of the current Commander afterwards',
}: {
  value: FormerRole;
  onChange: (role: FormerRole) => void;
  commsLeadTaken: boolean;
  label?: string;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Select id={id} value={value} onChange={(e) => onChange(e.target.value as FormerRole)}>
        <option value="RESPONDER">Responder</option>
        <option value="OBSERVER">Observer</option>
        <option value="COMMS_LEAD" disabled={commsLeadTaken}>
          Comms Lead{commsLeadTaken ? ' (taken)' : ''}
        </option>
      </Select>
    </div>
  );
}
