import type { IncidentDetail } from '@im/shared';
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
import { useServices } from '@/features/services/useServices';
import { ServicePicker } from '../components/ServicePicker';
import { incidentErrorMessage } from '../errors';
import { useReplaceServices } from '../hooks/useIncidentMutations';

/**
 * Edit the affected services (INC-6). Only active services are offered; an archived service already on the incident
 * stays selected with an "archived" tag and may be removed (IN-R10). Sends the full new list.
 */
export function EditServicesDialog({ incident, onClose }: { incident: IncidentDetail; onClose: () => void }) {
  const replace = useReplaceServices();
  const catalog = useServices({ q: '', status: 'ACTIVE', page: 1, pageSize: 100 });
  const [ids, setIds] = useState(incident.services.map((s) => s.id));
  const archivedLinked = incident.services.filter((s) => !s.isActive);

  const save = () =>
    replace.mutate(
      { id: incident.id, serviceIds: ids },
      {
        onSuccess: () => {
          toast.success('Affected services updated.');
          onClose();
        },
      },
    );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Affected services</DialogTitle>
          <DialogDescription>Pick 1 to 20 services. Archived services cannot be added.</DialogDescription>
        </DialogHeader>
        <ServicePicker
          options={catalog.data?.items ?? []}
          value={ids}
          onChange={setIds}
          extra={archivedLinked}
        />
        {replace.isError && (
          <p role="alert" className="text-sm text-destructive">
            {incidentErrorMessage(replace.error)}
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" disabled={ids.length === 0 || replace.isPending} onClick={save}>
            {replace.isPending ? 'Saving…' : 'Save'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
