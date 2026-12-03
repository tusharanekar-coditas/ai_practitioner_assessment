import type { IncidentDetail, ParticipantView, UserSummary } from '@im/shared';
import { useState } from 'react';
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
import { peopleErrorMessage } from './errorMessages';
import type { FormerRole } from './FormerRoleSelect';
import { FormerRoleSelect } from './FormerRoleSelect';
import { useHandoff } from './hooks/useParticipantMutations';
import { UserPicker } from './UserPicker';

/**
 * An Admin who is not the IC reassigns command to any active user (PPL-7, PE-R10). A person who is not on the
 * incident yet is added as Commander in the same step. The current Commander gets the role chosen here.
 */
export function ReassignCommanderDialog({
  incident,
  participants,
  onClose,
}: {
  incident: Pick<IncidentDetail, 'id' | 'number'>;
  participants: readonly ParticipantView[];
  onClose: () => void;
}) {
  const handoff = useHandoff(incident);
  const [user, setUser] = useState<UserSummary | null>(null);
  const [formerRole, setFormerRole] = useState<FormerRole>('RESPONDER');

  const currentIc = participants.find((p) => p.role === 'COMMANDER');
  const commsLead = participants.find((p) => p.role === 'COMMS_LEAD');
  const commsLeadTaken = commsLead !== undefined && commsLead.userId !== user?.id;

  const save = () => {
    if (!user) return;
    handoff.mutate(
      { userId: user.id, formerCommanderRole: formerRole },
      {
        onSuccess: () => {
          toast.success(`${user.name} is now Incident Commander.`);
          onClose();
        },
      },
    );
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Reassign Commander of {incident.number}</DialogTitle>
          <DialogDescription>
            Use this when the Incident Commander is not available. Pick any active user; they are added to the
            incident if they are not on it yet.
          </DialogDescription>
        </DialogHeader>
        <UserPicker
          label="New Incident Commander"
          value={user}
          onChange={(next) => {
            setUser(next);
            setFormerRole('RESPONDER');
          }}
          excludeIds={currentIc ? [currentIc.userId] : []}
        />
        <FormerRoleSelect value={formerRole} onChange={setFormerRole} commsLeadTaken={commsLeadTaken} />
        {handoff.isError && (
          <p role="alert" className="text-sm text-destructive">
            {peopleErrorMessage(handoff.error)}
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" disabled={!user || handoff.isPending} onClick={save}>
            {handoff.isPending ? 'Reassigning…' : 'Reassign'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
