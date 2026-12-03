import { AppRole, nameSchema, type UserDetail } from '@im/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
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
import { useUserMutations } from './hooks/useUserMutations';
import { userActionErrorMessage } from './messages';

const formSchema = z.object({ name: nameSchema, appRole: z.nativeEnum(AppRole) });
type FormValues = z.infer<typeof formSchema>;

interface EditUserDialogProps {
  /** The user being edited. Render with `key={user.id}` so the form starts fresh for each user. */
  user: UserDetail;
  /** The logged-in Admin. Changing your own role is not allowed (AU-R14). */
  isSelf: boolean;
  onClose: () => void;
}

/** Admin edits name and app role (UC-7). */
export function EditUserDialog({ user, isSelf, onClose }: EditUserDialogProps) {
  const { update } = useUserMutations();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { name: user.name, appRole: user.appRole },
  });

  const onSubmit = (values: FormValues) => {
    const changes: { name?: string; appRole?: AppRole } = {};
    if (values.name !== user.name) changes.name = values.name;
    if (values.appRole !== user.appRole) changes.appRole = values.appRole;
    if (Object.keys(changes).length === 0) return onClose();

    update.mutate(
      { id: user.id, ...changes },
      {
        onSuccess: () => {
          toast.success(`Saved changes to ${values.name}.`);
          onClose();
        },
      },
    );
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit user</DialogTitle>
          <DialogDescription>{user.email}</DialogDescription>
        </DialogHeader>
        <form noValidate className="flex flex-col gap-4" onSubmit={(e) => void handleSubmit(onSubmit)(e)}>
          <div className="flex flex-col gap-2">
            <Label htmlFor="edit-name">Name</Label>
            <Input id="edit-name" aria-invalid={errors.name ? true : undefined} {...register('name')} />
            {errors.name && <p className="text-sm text-destructive">{errors.name.message}</p>}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="edit-role">Role</Label>
            <Select id="edit-role" disabled={isSelf} {...register('appRole')}>
              <option value={AppRole.MEMBER}>Member</option>
              <option value={AppRole.ADMIN}>Admin</option>
            </Select>
            {isSelf && <p className="text-xs text-muted-foreground">You cannot change your own role.</p>}
          </div>
          {update.isError && (
            <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              {userActionErrorMessage(update.error)}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={update.isPending}>
              {update.isPending ? 'Saving…' : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
