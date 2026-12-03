import { zodResolver } from '@hookform/resolvers/zod';
import { createServiceSchema, type CreateServiceInput, type ServiceDetail } from '@im/shared';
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
import { incidentErrorMessage } from '@/features/incidents/errors';
import { ApiError } from '@/lib/api';
import { useServiceMutations } from './useServices';

/** Create (no `service`) or edit a catalog service (UC-9). A duplicate name shows on the name field. */
export function ServiceFormDialog({ service, onClose }: { service?: ServiceDetail; onClose: () => void }) {
  const { create, update } = useServiceMutations();
  const mutation = service ? update : create;
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<CreateServiceInput>({
    resolver: zodResolver(createServiceSchema),
    defaultValues: {
      name: service?.name ?? '',
      owningTeam: service?.owningTeam ?? '',
      description: service?.description ?? '',
    },
  });

  const onSubmit = (values: CreateServiceInput) => {
    const done = {
      onSuccess: () => {
        toast.success(service ? 'Service updated.' : 'Service created.');
        onClose();
      },
      onError: (err: unknown) => {
        if (err instanceof ApiError && err.code === 'SERVICE_NAME_TAKEN') {
          setError('name', { message: incidentErrorMessage(err) });
        }
      },
    };
    if (service) update.mutate({ id: service.id, ...values }, done);
    else create.mutate(values, done);
  };

  const serverError =
    mutation.error && !(mutation.error instanceof ApiError && mutation.error.code === 'SERVICE_NAME_TAKEN')
      ? incidentErrorMessage(mutation.error)
      : null;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{service ? 'Edit service' : 'New service'}</DialogTitle>
          <DialogDescription>Names are unique, ignoring upper and lower case.</DialogDescription>
        </DialogHeader>
        <form noValidate className="flex flex-col gap-4" onSubmit={(e) => void handleSubmit(onSubmit)(e)}>
          <div className="flex flex-col gap-2">
            <Label htmlFor="service-name">Name</Label>
            <Input id="service-name" aria-invalid={errors.name ? true : undefined} {...register('name')} />
            {errors.name && <p className="text-sm text-destructive">{errors.name.message}</p>}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="service-team">Owning team</Label>
            <Input
              id="service-team"
              aria-invalid={errors.owningTeam ? true : undefined}
              {...register('owningTeam')}
            />
            {errors.owningTeam && <p className="text-sm text-destructive">{errors.owningTeam.message}</p>}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="service-description">Description (optional)</Label>
            <Input id="service-description" {...register('description')} />
            {errors.description && <p className="text-sm text-destructive">{errors.description.message}</p>}
          </div>
          {serverError && (
            <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              {serverError}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? 'Saving…' : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
