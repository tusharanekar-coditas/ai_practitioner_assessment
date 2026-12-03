import { incidentSummarySchema, incidentTitleSchema, type IncidentDetail } from '@im/shared';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { incidentErrorMessage } from '../errors';
import { useUpdateIncident } from '../hooks/useIncidentMutations';

/** Summary and symptoms as plain text (no HTML or Markdown, spec section 12), with inline edit for IC / Responders. */
export function SummaryPanel({ incident }: { incident: IncidentDetail }) {
  const update = useUpdateIncident();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(incident.title);
  const [summary, setSummary] = useState(incident.summary);
  const [error, setError] = useState<string | null>(null);

  const start = () => {
    setTitle(incident.title);
    setSummary(incident.summary);
    setError(null);
    setEditing(true);
  };

  const save = () => {
    const input: { title?: string; summary?: string } = {};
    if (title.trim() !== incident.title) input.title = title;
    if (summary.trim() !== incident.summary) input.summary = summary;
    if (Object.keys(input).length === 0) {
      setEditing(false);
      return;
    }
    const checks = [
      input.title !== undefined ? incidentTitleSchema.safeParse(input.title) : null,
      input.summary !== undefined ? incidentSummarySchema.safeParse(input.summary) : null,
    ];
    const bad = checks.find((c) => c && !c.success);
    if (bad && !bad.success) {
      setError(bad.error.issues[0]?.message ?? 'Check the values');
      return;
    }
    update.mutate(
      { id: incident.id, ...input },
      {
        onSuccess: () => setEditing(false),
        onError: (err) => {
          setError(incidentErrorMessage(err));
          toast.error(incidentErrorMessage(err));
        },
      },
    );
  };

  return (
    <section aria-labelledby="summary-heading" className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h2 id="summary-heading" className="text-lg font-semibold">
          Summary
        </h2>
        {incident.viewer.canEdit && !editing && (
          <Button type="button" size="sm" variant="outline" onClick={start}>
            Edit summary
          </Button>
        )}
      </div>
      {editing ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="edit-title">Title</Label>
            <Input id="edit-title" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="edit-summary">Summary and symptoms</Label>
            <textarea
              id="edit-summary"
              rows={6}
              className="rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
            />
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <Button type="button" disabled={update.isPending} onClick={save}>
              Save
            </Button>
            <Button type="button" variant="outline" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <p className="whitespace-pre-wrap text-sm">{incident.summary}</p>
      )}
    </section>
  );
}
