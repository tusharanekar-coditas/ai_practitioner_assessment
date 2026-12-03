import type { UserSummary } from '@im/shared';
import { useId, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useUserSearch } from './hooks/useUserSearch';

/**
 * Searchable single-select of active users, for the add and reassign dialogs (`GET /users?q=`, key `['users', q]`).
 * `excludeIds` hides people who cannot be picked, for example those who are already on the incident.
 */
export function UserPicker({
  value,
  onChange,
  excludeIds = [],
  label = 'Find a person',
}: {
  value: UserSummary | null;
  onChange: (user: UserSummary | null) => void;
  excludeIds?: readonly string[];
  label?: string;
}) {
  const inputId = useId();
  const [q, setQ] = useState('');
  const results = useUserSearch(q);
  const options = (results.data ?? []).filter((u) => !excludeIds.includes(u.id));

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={inputId}>{label}</Label>
      {value ? (
        <div className="flex items-center gap-2">
          <Badge variant="secondary" className="gap-2">
            {value.name}
          </Badge>
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}>
            Change
          </Button>
        </div>
      ) : (
        <>
          <Input
            id={inputId}
            type="search"
            autoComplete="off"
            placeholder="Name or email"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          {results.isError && (
            <p role="alert" className="text-sm text-destructive">
              Could not search users.
            </p>
          )}
          <ul aria-label="People found" className="max-h-48 overflow-y-auto rounded-md border">
            {options.length === 0 && !results.isPending && (
              <li className="p-2 text-sm text-muted-foreground">Nobody found</li>
            )}
            {options.map((user) => (
              <li key={user.id}>
                <button
                  type="button"
                  className="flex w-full flex-col items-start px-3 py-2 text-left text-sm hover:bg-muted focus-visible:bg-muted"
                  onClick={() => onChange(user)}
                >
                  <span className="font-medium">{user.name}</span>
                  <span className="text-xs text-muted-foreground">{user.email}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
