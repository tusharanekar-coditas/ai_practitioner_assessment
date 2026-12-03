import { STATUS_LABELS, type IncidentDetail, type IncidentStatus } from '@im/shared';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { useChangeStatus } from '../hooks/useIncidentMutations';
import { CloseConfirmDialog } from './CloseConfirmDialog';

/**
 * IC moves the incident to the next status (UC-3). The menu lists only `viewer.allowedNextStatuses`; Closed asks for
 * confirmation first. Shown only when `viewer.canChangeStatus`.
 */
export function StatusControl({
  incident,
  onError,
}: {
  incident: IncidentDetail;
  onError: (err: unknown) => void;
}) {
  const change = useChangeStatus();
  const [target, setTarget] = useState<'' | IncidentStatus>('');
  const [note, setNote] = useState('');
  const [confirming, setConfirming] = useState(false);

  const send = (status: IncidentStatus) =>
    change.mutate(
      { incident, status, ...(note.trim() ? { note: note.trim() } : {}) },
      {
        onSuccess: () => {
          setTarget('');
          setNote('');
          setConfirming(false);
        },
        onError: (err) => {
          setConfirming(false);
          onError(err);
        },
      },
    );

  const submit = () => {
    if (!target) return;
    if (target === 'CLOSED') setConfirming(true);
    else send(target);
  };

  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="flex w-44 flex-col gap-1.5">
        <Label htmlFor="status-select">Change status</Label>
        <Select
          id="status-select"
          value={target}
          onChange={(e) => setTarget(e.target.value as '' | IncidentStatus)}
        >
          <option value="">Choose…</option>
          {incident.viewer.allowedNextStatuses.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABELS[s]}
            </option>
          ))}
        </Select>
      </div>
      <div className="flex min-w-[10rem] flex-1 flex-col gap-1.5">
        <Label htmlFor="status-note">Status note (optional)</Label>
        <Input id="status-note" value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
      </div>
      <Button type="button" variant="outline" disabled={!target || change.isPending} onClick={submit}>
        Change status
      </Button>
      {confirming && (
        <CloseConfirmDialog
          incident={incident}
          pending={change.isPending}
          onConfirm={() => send('CLOSED')}
          onCancel={() => setConfirming(false)}
        />
      )}
    </div>
  );
}
