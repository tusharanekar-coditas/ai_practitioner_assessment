import { passwordSchema } from '@im/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiError } from '@/lib/api';
import { useChangePassword } from './hooks/useChangePassword';
import { useLogout } from './hooks/useLogout';
import { useMe } from './hooks/useMe';

/** Same password rules as the server (`passwordSchema`), plus the confirm field. */
const formSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required'),
    newPassword: passwordSchema,
    confirmPassword: z.string().min(1, 'Confirm the new password'),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match',
  })
  .refine((v) => v.newPassword !== v.currentPassword, {
    path: ['newPassword'],
    message: 'New password must be different from the current one',
  });

type FormValues = z.infer<typeof formSchema>;

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="text-sm text-destructive">
      {message}
    </p>
  );
}

const GENERIC_ERROR = 'Something went wrong. Please try again.';

/**
 * `/account/password` (UC-5). When the user must change the password (AU-R6) this is the only page they can
 * use: just the form and a logout button.
 */
export function ChangePasswordPage() {
  const me = useMe();
  const navigate = useNavigate();
  const change = useChangePassword();
  const logout = useLogout();
  const forced = me.data?.mustChangePassword === true;

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' },
  });

  const onSubmit = (values: FormValues) => {
    change.mutate(
      { currentPassword: values.currentPassword, newPassword: values.newPassword },
      {
        onSuccess: () => {
          toast.success('Password changed');
          navigate('/', { replace: true });
        },
        onError: (err) => {
          if (err instanceof ApiError && err.code === 'INVALID_CURRENT_PASSWORD') {
            setError('currentPassword', { message: 'Current password is incorrect' });
          }
        },
      },
    );
  };

  // The wrong-current-password error is shown on its field; everything else in an alert.
  const err = change.error;
  const serverError = !err
    ? null
    : err instanceof ApiError && err.code === 'INVALID_CURRENT_PASSWORD'
      ? null
      : err instanceof ApiError && err.code === 'VALIDATION_ERROR'
        ? err.message
        : GENERIC_ERROR;

  return (
    <div className="mx-auto w-full max-w-md">
      <Card>
        <CardHeader>
          <CardTitle className="text-xl">Change password</CardTitle>
          <CardDescription>
            {forced
              ? 'You must choose a new password before you can use the app.'
              : 'Choose a new password. Your other sessions will be logged out.'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form noValidate className="flex flex-col gap-4" onSubmit={(e) => void handleSubmit(onSubmit)(e)}>
            <div className="flex flex-col gap-2">
              <Label htmlFor="currentPassword">Current password</Label>
              <Input
                id="currentPassword"
                type="password"
                autoComplete="current-password"
                aria-invalid={errors.currentPassword ? true : undefined}
                aria-describedby={errors.currentPassword ? 'currentPassword-error' : undefined}
                {...register('currentPassword')}
              />
              <FieldError id="currentPassword-error" message={errors.currentPassword?.message} />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="newPassword">New password</Label>
              <Input
                id="newPassword"
                type="password"
                autoComplete="new-password"
                aria-invalid={errors.newPassword ? true : undefined}
                aria-describedby={errors.newPassword ? 'newPassword-error' : undefined}
                {...register('newPassword')}
              />
              <FieldError id="newPassword-error" message={errors.newPassword?.message} />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="confirmPassword">Confirm new password</Label>
              <Input
                id="confirmPassword"
                type="password"
                autoComplete="new-password"
                aria-invalid={errors.confirmPassword ? true : undefined}
                aria-describedby={errors.confirmPassword ? 'confirmPassword-error' : undefined}
                {...register('confirmPassword')}
              />
              <FieldError id="confirmPassword-error" message={errors.confirmPassword?.message} />
            </div>
            {serverError && (
              <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
                {serverError}
              </p>
            )}
            <div className="flex items-center gap-2">
              <Button type="submit" disabled={change.isPending}>
                {change.isPending ? 'Saving…' : 'Change password'}
              </Button>
              {forced && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => logout.mutate()}
                  disabled={logout.isPending}
                >
                  Log out
                </Button>
              )}
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
