import type { IncidentDetail, ParticipantView } from '@im/shared';
import { useId, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { peopleErrorMessage } from './errorMessages';
import type { FormerRole } from './FormerRoleSelect';
import { FormerRoleSelect } from './FormerRoleSelect';
import { useHandoff } from './hooks/useParticipantMutations';

/**
 * IC hands off command to another participant (UC-7, PPL-3). The new Commander must already be a participant and
 * active. The IC picks their own role afterwards: Responder by default, Observer, or Comms Lead when that slot is free
 * or held by the new Commander.
 */
export function HandoffDialog({
  incident,
  participants,
  initialUserId,
  onClose,
}: {
  incident: Pick<IncidentDetail, 'id' | 'number'>;
  participants: readonly ParticipantView[];
  /** Preselected target, when opened from a row's "Make Commander". */
  initialUserId?: string;
  onClose: () => void;
}) {
  const handoff = useHandoff(incident);
  const candidates = participants.filter((p) => p.role !== 'COMMANDER' && p.isActive);
  const [userId, setUserId] = useState(initialUserId ?? candidates[0]?.userId ?? '');
  const [formerRole, setFormerRole] = useState<FormerRole>('RESPONDER');
  const targetId = useId();

  const commsLead = participants.find((p) => p.role === 'COMMS_LEAD');
  const commsLeadTaken = commsLead !== undefined && commsLead.userId !== userId;

  const save = () =>
    handoff.mutate(
      { userId, formerCommanderRole: formerRole },
      {
        onSuccess: () => {
          toast.success('Command handed off.');
          onClose();
        },
      },
    );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Hand off command of {incident.number}</DialogTitle>
          <DialogDescription>
            The person you pick becomes Incident Commander at once. There is always exactly one.
          </DialogDescription>
        </DialogHeader>
        {candidates.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nobody else on this incident can take command yet. Add a person first.
          </p>
        ) : (
          <>
            <div className="flex flex-col gap-2">
              <Label htmlFor={targetId}>New Incident Commander</Label>
              <Select
                id={targetId}
                value={userId}
                onChange={(e) => {
                  setUserId(e.target.value);
                  // The slot may have been the new Commander's own: do not keep a value that became invalid.
                  setFormerRole('RESPONDER');
                }}
              >
                {candidates.map((p) => (
                  <option key={p.userId} value={p.userId}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </div>
            <FormerRoleSelect value={formerRole} onChange={setFormerRole} commsLeadTaken={commsLeadTaken} />
          </>
        )}
        {handoff.isError && (
          <p role="alert" className="text-sm text-destructive">
            {peopleErrorMessage(handoff.error)}
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" disabled={!userId || handoff.isPending} onClick={save}>
            {handoff.isPending ? 'Handing off…' : 'Hand off'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
