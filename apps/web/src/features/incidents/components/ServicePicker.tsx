import { MAX_SERVICES_PER_INCIDENT, type ServiceRef } from '@im/shared';
import { useId, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface ServicePickerProps {
  /** Services that can be picked (active ones). */
  options: ServiceRef[];
  /** Selected service IDs. */
  value: string[];
  onChange: (ids: string[]) => void;
  /**
   * Services that are selected but not in `options`, e.g. archived ones already on the incident (IN-R10).
   * They show as selected with an "archived" tag and can be removed, but not added again once removed.
   */
  extra?: ServiceRef[];
  max?: number;
  invalid?: boolean;
  id?: string;
}

/**
 * Searchable multi-select of catalog services (INC-1, I2). Type to narrow the list, tick to select, at most `max`
 * (20) at a time. Selected services show as chips that can be removed.
 */
export function ServicePicker({
  options,
  value,
  onChange,
  extra = [],
  max = MAX_SERVICES_PER_INCIDENT,
  invalid,
  id,
}: ServicePickerProps) {
  const autoId = useId();
  const baseId = id ?? autoId;
  const [search, setSearch] = useState('');

  const known = new Map([...extra, ...options].map((s) => [s.id, s]));
  const needle = search.trim().toLowerCase();
  const visible = options.filter((s) => s.name.toLowerCase().includes(needle));
  const atLimit = value.length >= max;

  const toggle = (serviceId: string) => {
    if (value.includes(serviceId)) onChange(value.filter((v) => v !== serviceId));
    else if (!atLimit) onChange([...value, serviceId]);
  };

  return (
    <div className="flex flex-col gap-2" aria-invalid={invalid ? true : undefined}>
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Selected services">
          {value.map((serviceId) => {
            const service = known.get(serviceId);
            return (
              <li key={serviceId}>
                <Badge variant="secondary" className="gap-2">
                  {service?.name ?? serviceId}
                  {service && !service.isActive && <span className="text-muted-foreground">(archived)</span>}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-auto p-0"
                    aria-label={`Remove ${service?.name ?? 'service'}`}
                    onClick={() => onChange(value.filter((v) => v !== serviceId))}
                  >
                    ×
                  </Button>
                </Badge>
              </li>
            );
          })}
        </ul>
      )}
      <Label htmlFor={`${baseId}-search`} className="sr-only">
        Search services
      </Label>
      <Input
        id={`${baseId}-search`}
        type="search"
        placeholder="Search services"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <fieldset className="max-h-48 overflow-y-auto rounded-md border p-2">
        <legend className="sr-only">Services</legend>
        {visible.length === 0 ? (
          <p className="p-2 text-sm text-muted-foreground">No matching services.</p>
        ) : (
          visible.map((service) => {
            const checked = value.includes(service.id);
            return (
              <label
                key={service.id}
                className="flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-accent"
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={!checked && atLimit}
                  onChange={() => toggle(service.id)}
                />
                {service.name}
              </label>
            );
          })
        )}
      </fieldset>
      <p className="text-xs text-muted-foreground">
        {value.length} of {max} selected
      </p>
    </div>
  );
}
