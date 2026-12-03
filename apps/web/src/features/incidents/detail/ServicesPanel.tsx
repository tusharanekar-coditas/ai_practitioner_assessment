import type { IncidentDetail } from '@im/shared';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EditServicesDialog } from './EditServicesDialog';

/** Affected services with an "archived" tag; IC / Responders can edit them (INC-6). */
export function ServicesPanel({ incident }: { incident: IncidentDetail }) {
  const [editing, setEditing] = useState(false);
  return (
    <section aria-labelledby="services-heading" className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h2 id="services-heading" className="text-lg font-semibold">
          Affected services
        </h2>
        {incident.viewer.canEdit && (
          <Button type="button" size="sm" variant="outline" onClick={() => setEditing(true)}>
            Edit services
          </Button>
        )}
      </div>
      <ul className="flex flex-wrap gap-2">
        {incident.services.map((s) => (
          <li key={s.id}>
            <Badge variant="outline">
              {s.name}
              {!s.isActive && <span className="ml-1 text-muted-foreground">(archived)</span>}
            </Badge>
          </li>
        ))}
      </ul>
      {editing && <EditServicesDialog incident={incident} onClose={() => setEditing(false)} />}
    </section>
  );
}
