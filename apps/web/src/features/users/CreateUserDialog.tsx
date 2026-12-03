import { AppRole, createUserSchema, type CreateUserInput } from '@im/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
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
import { useUserMutations } from './hooks/useUserMutations';
import { userActionErrorMessage } from './messages';

const EMPTY: CreateUserInput = { email: '', name: '', appRole: AppRole.MEMBER, temporaryPassword: '' };

/** Admin creates a user with a temporary password (UC-6). The new user must change it at first login. */
export function CreateUserDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { create } = useUserMutations();
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors },
  } = useForm<CreateUserInput>({ resolver: zodResolver(createUserSchema), defaultValues: EMPTY });

  const close = (next: boolean) => {
    if (!next) {
      reset(EMPTY);
      create.reset();
    }
    onOpenChange(next);
  };

  const onSubmit = (values: CreateUserInput) => {
    create.mutate(values, {
      onSuccess: (user) => {
        toast.success(
          `User created. Share the temporary password with ${user.name}: they must change it at first login.`,
        );
        close(false);
      },
      onError: (err) => {
        if (err instanceof ApiError && err.code === 'EMAIL_TAKEN') {
          setError('email', { message: userActionErrorMessage(err) });
        }
      },
    });
  };

  const serverError =
    create.error && !(create.error instanceof ApiError && create.error.code === 'EMAIL_TAKEN')
      ? userActionErrorMessage(create.error)
      : null;

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New user</DialogTitle>
          <DialogDescription>
            Set a temporary password and share it with the user. They must change it when they first log in.
          </DialogDescription>
        </DialogHeader>
        <form noValidate className="flex flex-col gap-4" onSubmit={(e) => void handleSubmit(onSubmit)(e)}>
          <div className="flex flex-col gap-2">
            <Label htmlFor="create-email">Email</Label>
            <Input
              id="create-email"
              type="email"
              autoComplete="off"
              aria-invalid={errors.email ? true : undefined}
              {...register('email')}
            />
            {errors.email && <p className="text-sm text-destructive">{errors.email.message}</p>}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="create-name">Name</Label>
            <Input
              id="create-name"
              autoComplete="off"
              aria-invalid={errors.name ? true : undefined}
              {...register('name')}
            />
            {errors.name && <p className="text-sm text-destructive">{errors.name.message}</p>}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="create-role">Role</Label>
            <Select id="create-role" {...register('appRole')}>
              <option value={AppRole.MEMBER}>Member</option>
              <option value={AppRole.ADMIN}>Admin</option>
            </Select>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="create-password">Temporary password</Label>
            <Input
              id="create-password"
              type="text"
              autoComplete="off"
              aria-invalid={errors.temporaryPassword ? true : undefined}
              {...register('temporaryPassword')}
            />
            {errors.temporaryPassword && (
              <p className="text-sm text-destructive">{errors.temporaryPassword.message}</p>
            )}
          </div>
          {serverError && (
            <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              {serverError}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => close(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={create.isPending}>
              {create.isPending ? 'Creating…' : 'Create user'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
