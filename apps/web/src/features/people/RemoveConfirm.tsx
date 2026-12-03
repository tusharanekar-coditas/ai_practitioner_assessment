import type { ParticipantView } from '@im/shared';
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
import { useRemoveParticipant } from './hooks/useParticipantMutations';

/** Confirmation before the IC removes a participant (UC-6). The timeline keeps the history. */
export function RemoveConfirm({
  incidentId,
  participant,
  onClose,
}: {
  incidentId: string;
  participant: ParticipantView;
  onClose: () => void;
}) {
  const remove = useRemoveParticipant(incidentId);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Remove {participant.name}?</DialogTitle>
          <DialogDescription>
            They leave this incident. The timeline keeps a record. They can join again later.
          </DialogDescription>
        </DialogHeader>
        {remove.isError && (
          <p role="alert" className="text-sm text-destructive">
            {peopleErrorMessage(remove.error)}
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={remove.isPending}
            onClick={() => remove.mutate(participant.userId, { onSuccess: onClose })}
          >
            {remove.isPending ? 'Removing…' : 'Remove'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
