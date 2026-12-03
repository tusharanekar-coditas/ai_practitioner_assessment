import type { UserDetail } from '@im/shared';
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
import { useUserMutations } from './hooks/useUserMutations';
import { userActionErrorMessage } from './messages';

/** Confirmation before deactivating a user (UC-8). Failures (last Admin, Incident Commander) show in the dialog. */
export function DeactivateConfirm({ user, onClose }: { user: UserDetail; onClose: () => void }) {
  const { deactivate } = useUserMutations();

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Deactivate {user.name}?</DialogTitle>
          <DialogDescription>
            They will be logged out at once and cannot log in until you reactivate them. Their history stays.
          </DialogDescription>
        </DialogHeader>
        {deactivate.isError && (
          <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
            {userActionErrorMessage(deactivate.error)}
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={deactivate.isPending}
            onClick={() =>
              deactivate.mutate(
                { id: user.id },
                {
                  onSuccess: () => {
                    toast.success(`${user.name} was deactivated.`);
                    onClose();
                  },
                },
              )
            }
          >
            {deactivate.isPending ? 'Deactivating…' : 'Deactivate'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
