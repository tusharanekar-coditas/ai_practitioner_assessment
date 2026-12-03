import type {
  ActionItemView,
  ActionType,
  CreateActionItemInput,
  UpdateActionItemInput,
  UserSummary,
} from '@im/shared';
import { ACTION_DESCRIPTION_MAX, ACTION_TITLE_MAX } from '@im/shared';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { ApiError } from '@/lib/api';
import { UserPicker } from '@/features/people/UserPicker';
import { actionErrorMessage } from './errorMessages';
import { refOf, useCreateAction, useUpdateAction } from './hooks/useActionMutations';
import { ACTION_TYPE_LABELS } from './labels';
import { localToday } from './localToday';

type Props = { incidentId: string; onClose: () => void } & (
  { mode: 'create'; action?: undefined } | { mode: 'edit'; action: ActionItemView }
);

/**
 * Create / edit dialog (UC-1, UC-3). Create has a type field; edit does not (`type` never changes) and sends only the
 * fields that changed. The owner comes from the active-user picker (`['users', q]`). A due date before the viewer's
 * local today shows a warning but can still be saved (AC-R15). Server errors stay in the dialog: `INVALID_OWNER` on
 * the owner field, everything else as a general message.
 */
export function ActionFormDialog(props: Props) {
  const { incidentId, onClose } = props;
  const editing = props.mode === 'edit' ? props.action : null;
  const create = useCreateAction(incidentId);
  const update = useUpdateAction();
  const mutation = editing ? update : create;

  const [title, setTitle] = useState(editing?.title ?? '');
  const [type, setType] = useState<ActionType>('MITIGATION');
  const [owner, setOwner] = useState<UserSummary | null>(
    editing ? { id: editing.owner.id, name: editing.owner.name, email: '' } : null,
  );
  const [description, setDescription] = useState(editing?.description ?? '');
  const [dueDate, setDueDate] = useState(editing?.dueDate ?? '');
  const [titleError, setTitleError] = useState<string | null>(null);
  const [ownerError, setOwnerError] = useState<string | null>(null);
  const titleId = useId();
  const typeId = useId();
  const descriptionId = useId();
  const dueId = useId();

  const pastDue = dueDate !== '' && dueDate < localToday();
  const serverError = mutation.error;
  const ownerRefused = serverError instanceof ApiError && serverError.code === 'INVALID_OWNER';

  const submit = () => {
    const trimmed = title.trim();
    setTitleError(null);
    setOwnerError(null);
    if (trimmed === '') return setTitleError('Title is required');
    if (trimmed.length > ACTION_TITLE_MAX) {
      return setTitleError(`Title must be at most ${ACTION_TITLE_MAX} characters`);
    }
    if (!owner) return setOwnerError('Pick an owner');
    if (description.trim().length > ACTION_DESCRIPTION_MAX) return;
    const done = (message: string) => ({
      onSuccess: () => {
        toast.success(message);
        onClose();
      },
    });

    if (editing) {
      const input: UpdateActionItemInput = {};
      if (trimmed !== editing.title) input.title = trimmed;
      if (owner.id !== editing.owner.id) input.ownerId = owner.id;
      if (description.trim() !== (editing.description ?? '')) input.description = description.trim();
      if ((dueDate || null) !== editing.dueDate) input.dueDate = dueDate || null;
      update.mutate({ action: refOf(editing), input }, done('Action updated.'));
      return;
    }
    const input: CreateActionItemInput = { title: trimmed, type, ownerId: owner.id };
    if (description.trim() !== '') input.description = description.trim();
    if (dueDate !== '') input.dueDate = dueDate;
    create.mutate(input, done('Action added.'));
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{editing ? 'Edit action' : 'Add action'}</DialogTitle>
          <DialogDescription>
            {editing
              ? 'Change the title, owner, description or due date.'
              : 'The owner can be any active user. They do not have to be on the incident.'}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <Label htmlFor={titleId}>Title</Label>
          <Input
            id={titleId}
            value={title}
            aria-invalid={titleError !== null}
            onChange={(e) => setTitle(e.target.value)}
          />
          {titleError && (
            <p role="alert" className="text-sm text-destructive">
              {titleError}
            </p>
          )}
        </div>
        {!editing && (
          <div className="flex flex-col gap-2">
            <Label htmlFor={typeId}>Type</Label>
            <Select id={typeId} value={type} onChange={(e) => setType(e.target.value as ActionType)}>
              <option value="MITIGATION">{ACTION_TYPE_LABELS.MITIGATION}</option>
              <option value="FOLLOW_UP">{ACTION_TYPE_LABELS.FOLLOW_UP}</option>
            </Select>
          </div>
        )}
        <UserPicker value={owner} onChange={setOwner} label="Owner" />
        {(ownerError || ownerRefused) && (
          <p role="alert" className="text-sm text-destructive">
            {ownerError ?? actionErrorMessage(serverError)}
          </p>
        )}
        <div className="flex flex-col gap-2">
          <Label htmlFor={descriptionId}>Description (optional)</Label>
          <textarea
            id={descriptionId}
            rows={3}
            className="flex w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor={dueId}>Due date (optional)</Label>
          <Input id={dueId} type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          {pastDue && (
            <p className="text-sm text-amber-700">This date is in the past. You can still save it.</p>
          )}
        </div>
        {mutation.isError && !ownerRefused && (
          <p role="alert" className="text-sm text-destructive">
            {actionErrorMessage(serverError)}
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" disabled={mutation.isPending} onClick={submit}>
            {mutation.isPending ? 'Saving…' : editing ? 'Save' : 'Add'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
