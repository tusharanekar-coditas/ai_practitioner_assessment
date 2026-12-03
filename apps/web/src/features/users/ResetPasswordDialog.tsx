import { resetPasswordSchema, type ResetPasswordInput, type UserDetail } from '@im/shared';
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
import { useUserMutations } from './hooks/useUserMutations';
import { userActionErrorMessage } from './messages';

/** Admin sets a temporary password for another user (UC-9). Ends their sessions; they must change it at login. */
export function ResetPasswordDialog({ user, onClose }: { user: UserDetail; onClose: () => void }) {
  const { resetPassword } = useUserMutations();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ResetPasswordInput>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { temporaryPassword: '' },
  });

  const onSubmit = ({ temporaryPassword }: ResetPasswordInput) => {
    resetPassword.mutate(
      { id: user.id, temporaryPassword },
      {
        onSuccess: () => {
          toast.success(
            `Password reset. Share the temporary password with ${user.name}: they must change it at next login.`,
          );
          onClose();
        },
      },
    );
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Reset password</DialogTitle>
          <DialogDescription>
            Set a temporary password for {user.name}. They will be logged out everywhere and must change it at
            next login.
          </DialogDescription>
        </DialogHeader>
        <form noValidate className="flex flex-col gap-4" onSubmit={(e) => void handleSubmit(onSubmit)(e)}>
          <div className="flex flex-col gap-2">
            <Label htmlFor="reset-password">Temporary password</Label>
            <Input
              id="reset-password"
              type="text"
              autoComplete="off"
              aria-invalid={errors.temporaryPassword ? true : undefined}
              {...register('temporaryPassword')}
            />
            {errors.temporaryPassword && (
              <p className="text-sm text-destructive">{errors.temporaryPassword.message}</p>
            )}
          </div>
          {resetPassword.isError && (
            <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              {userActionErrorMessage(resetPassword.error)}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={resetPassword.isPending}>
              {resetPassword.isPending ? 'Resetting…' : 'Reset password'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
