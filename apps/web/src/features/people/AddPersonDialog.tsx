import type { UserSummary } from '@im/shared';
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
import { useAddParticipant } from './hooks/useParticipantMutations';
import { UserPicker } from './UserPicker';

type AddRole = 'COMMS_LEAD' | 'RESPONDER' | 'OBSERVER';

/**
 * IC adds a person (UC-2): pick an active user, pick a role (Commander is not offered; Comms Lead is disabled while
 * someone holds it). Errors stay in the dialog so the IC can fix the choice and try again.
 */
export function AddPersonDialog({
  incidentId,
  commsLeadTaken,
  participantIds,
  onClose,
}: {
  incidentId: string;
  commsLeadTaken: boolean;
  participantIds: readonly string[];
  onClose: () => void;
}) {
  const add = useAddParticipant(incidentId);
  const [user, setUser] = useState<UserSummary | null>(null);
  const [role, setRole] = useState<AddRole>('RESPONDER');
  const roleId = useId();

  const save = () => {
    if (!user) return;
    add.mutate(
      { userId: user.id, role },
      {
        onSuccess: () => {
          toast.success(`${user.name} was added.`);
          onClose();
        },
      },
    );
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add person</DialogTitle>
          <DialogDescription>
            They are added at once and see the incident in their list. Use Hand off to make someone the
            Incident Commander.
          </DialogDescription>
        </DialogHeader>
        <UserPicker value={user} onChange={setUser} excludeIds={participantIds} />
        <div className="flex flex-col gap-2">
          <Label htmlFor={roleId}>Role</Label>
          <Select id={roleId} value={role} onChange={(e) => setRole(e.target.value as AddRole)}>
            <option value="COMMS_LEAD" disabled={commsLeadTaken}>
              Comms Lead{commsLeadTaken ? ' (taken)' : ''}
            </option>
            <option value="RESPONDER">Responder</option>
            <option value="OBSERVER">Observer</option>
          </Select>
        </div>
        {add.isError && (
          <p role="alert" className="text-sm text-destructive">
            {peopleErrorMessage(add.error)}
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" disabled={!user || add.isPending} onClick={save}>
            {add.isPending ? 'Adding…' : 'Add'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
