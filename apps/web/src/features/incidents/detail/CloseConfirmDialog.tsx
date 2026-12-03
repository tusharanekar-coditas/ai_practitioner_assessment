import type { IncidentDetail } from '@im/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

/**
 * Confirmation before closing (spec section 9.1). For SEV3 / SEV4 with an unpublished postmortem it warns that the
 * draft will freeze. The postmortem status comes from the `postmortem` slot's query once `timeline-postmortem`
 * exists; until then nothing is cached and no warning shows.
 */
export function CloseConfirmDialog({
  incident,
  pending,
  onConfirm,
  onCancel,
}: {
  incident: IncidentDetail;
  pending: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const queryClient = useQueryClient();
  const postmortem = queryClient.getQueryData<{ status?: string }>([
    'incidents',
    'detail',
    incident.id,
    'postmortem',
  ]);
  const unpublished =
    (incident.severity === 'SEV3' || incident.severity === 'SEV4') &&
    (postmortem?.status === 'DRAFT' || postmortem?.status === 'IN_REVIEW');

  return (
    <Dialog open onOpenChange={(open) => !open && onCancel()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Close {incident.number}?</DialogTitle>
          <DialogDescription>
            A closed incident is read-only and cannot be reopened. Make sure it is really finished.
          </DialogDescription>
        </DialogHeader>
        {unpublished && (
          <p role="alert" className="rounded-md bg-yellow-100 p-3 text-sm text-yellow-900">
            The postmortem is not published yet. Its draft will freeze when you close this incident.
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="button" variant="destructive" disabled={pending} onClick={onConfirm}>
            {pending ? 'Closing…' : 'Close incident'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
