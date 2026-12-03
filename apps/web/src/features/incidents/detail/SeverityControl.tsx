import type { IncidentDetail, Severity } from '@im/shared';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { useChangeSeverity } from '../hooks/useIncidentMutations';

const SEVERITIES: Severity[] = ['SEV1', 'SEV2', 'SEV3', 'SEV4'];

/** IC changes severity with an optional note (UC-2, I9). Shown only when `viewer.canChangeSeverity`. */
export function SeverityControl({
  incident,
  onError,
}: {
  incident: IncidentDetail;
  onError: (err: unknown) => void;
}) {
  const change = useChangeSeverity();
  const [severity, setSeverity] = useState<Severity>(incident.severity);
  const [note, setNote] = useState('');

  const submit = () =>
    change.mutate(
      { id: incident.id, severity, ...(note.trim() ? { note: note.trim() } : {}) },
      { onSuccess: () => setNote(''), onError },
    );

  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="flex w-32 flex-col gap-1.5">
        <Label htmlFor="severity-select">Severity</Label>
        <Select
          id="severity-select"
          value={severity}
          onChange={(e) => setSeverity(e.target.value as Severity)}
        >
          {SEVERITIES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </Select>
      </div>
      <div className="flex min-w-[10rem] flex-1 flex-col gap-1.5">
        <Label htmlFor="severity-note">Severity note (optional)</Label>
        <Input id="severity-note" value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
      </div>
      <Button type="button" variant="outline" disabled={change.isPending} onClick={submit}>
        Change severity
      </Button>
    </div>
  );
}
