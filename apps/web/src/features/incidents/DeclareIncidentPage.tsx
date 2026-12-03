import { zodResolver } from '@hookform/resolvers/zod';
import { SEVERITY_META, declareIncidentSchema, type DeclareIncidentInput, type Severity } from '@im/shared';
import { Controller, useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useMe } from '@/features/auth/hooks/useMe';
import { useServices } from '@/features/services/useServices';
import { ApiError } from '@/lib/api';
import { ServicePicker } from './components/ServicePicker';
import { incidentErrorMessage } from './errors';
import { useDeclareIncident } from './hooks/useIncidentMutations';

const SEVERITIES: Severity[] = ['SEV1', 'SEV2', 'SEV3', 'SEV4'];

type FormValues = Omit<DeclareIncidentInput, 'severity'> & { severity: Severity | '' };

/**
 * `/incidents/new`: declare an incident on one screen (INC-1, NFR-4). Severity options show their meaning as hints.
 * Success goes to the new incident's page; the declarer is its IC.
 */
export function DeclareIncidentPage() {
  const navigate = useNavigate();
  const me = useMe();
  const declare = useDeclareIncident();
  const catalog = useServices({ q: '', status: 'ACTIVE', page: 1, pageSize: 100 });
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(declareIncidentSchema) as never,
    defaultValues: { title: '', severity: '', summary: '', serviceIds: [] },
  });

  const onSubmit = (values: FormValues) => {
    if (declare.isPending) return;
    declare.mutate(values as DeclareIncidentInput, {
      onSuccess: (incident) => navigate(`/incidents/${incident.number}`),
      onError: (err) => {
        if (err instanceof ApiError && err.code === 'INVALID_SERVICE') {
          setError('serviceIds', { message: incidentErrorMessage(err) });
        }
      },
    });
  };

  const serverError =
    declare.error && !(declare.error instanceof ApiError && declare.error.code === 'INVALID_SERVICE')
      ? incidentErrorMessage(declare.error)
      : null;
  const catalogEmpty = catalog.data !== undefined && catalog.data.items.length === 0;

  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-4">
      <h1 className="text-2xl font-semibold">Declare incident</h1>

      {catalogEmpty && (
        <p role="status" className="rounded-md bg-muted p-3 text-sm">
          There are no services in the catalog yet, so an incident cannot be declared.{' '}
          {me.data?.appRole === 'ADMIN' ? (
            <Link className="underline" to="/admin/services">
              Add a service
            </Link>
          ) : (
            'Ask an Admin to add one.'
          )}
        </p>
      )}

      <form noValidate className="flex flex-col gap-4" onSubmit={(e) => void handleSubmit(onSubmit)(e)}>
        <div className="flex flex-col gap-2">
          <Label htmlFor="declare-title">Title</Label>
          <Input
            id="declare-title"
            autoComplete="off"
            aria-invalid={errors.title ? true : undefined}
            {...register('title')}
          />
          {errors.title && <p className="text-sm text-destructive">{errors.title.message}</p>}
        </div>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">Severity</legend>
          {SEVERITIES.map((s) => (
            <label key={s} className="flex items-start gap-2 text-sm">
              <input type="radio" value={s} className="mt-1" {...register('severity')} />
              <span>
                <span className="font-medium">{s}</span>
                <span className="block text-muted-foreground">{SEVERITY_META[s].meaning}</span>
              </span>
            </label>
          ))}
          {errors.severity && <p className="text-sm text-destructive">Choose a severity</p>}
        </fieldset>

        <div className="flex flex-col gap-2">
          <Label htmlFor="declare-summary">Summary and symptoms</Label>
          <textarea
            id="declare-summary"
            rows={5}
            className="rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring aria-invalid:border-destructive"
            aria-invalid={errors.summary ? true : undefined}
            {...register('summary')}
          />
          {errors.summary && <p className="text-sm text-destructive">{errors.summary.message}</p>}
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="declare-services-search">Affected services</Label>
          <Controller
            control={control}
            name="serviceIds"
            render={({ field }) => (
              <ServicePicker
                id="declare-services"
                options={catalog.data?.items ?? []}
                value={field.value}
                onChange={field.onChange}
                invalid={!!errors.serviceIds}
              />
            )}
          />
          {errors.serviceIds && (
            <p className="text-sm text-destructive">
              {errors.serviceIds.message ?? errors.serviceIds.root?.message}
            </p>
          )}
        </div>

        {serverError && (
          <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
            {serverError}
          </p>
        )}
        <div>
          <Button type="submit" disabled={declare.isPending}>
            {declare.isPending ? 'Declaring…' : 'Declare incident'}
          </Button>
        </div>
      </form>
    </section>
  );
}
