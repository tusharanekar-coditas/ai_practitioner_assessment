import type { AppRole, UserDetail } from '@im/shared';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { useMe } from '@/features/auth/hooks/useMe';
import { CreateUserDialog } from './CreateUserDialog';
import { DeactivateConfirm } from './DeactivateConfirm';
import { EditUserDialog } from './EditUserDialog';
import { useUserMutations } from './hooks/useUserMutations';
import { useUsers } from './hooks/useUsers';
import { userActionErrorMessage } from './messages';
import { ResetPasswordDialog } from './ResetPasswordDialog';
import { UsersTable } from './UsersTable';

const PAGE_SIZE = 20;
const SEARCH_DELAY_MS = 250;

type Dialogs =
  | { type: 'none' }
  | { type: 'create' }
  | { type: 'edit'; user: UserDetail }
  | { type: 'reset'; user: UserDetail }
  | { type: 'deactivate'; user: UserDetail };

function useDebounced<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

/** `/admin/users` (UC-6 to UC-10): search, filter, create, edit, reset password, deactivate and reactivate. */
export function UsersAdminPage() {
  const me = useMe();
  const { reactivate } = useUserMutations();

  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'' | 'true' | 'false'>('');
  const [role, setRole] = useState<'' | AppRole>('');
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState<Dialogs>({ type: 'none' });

  const q = useDebounced(search, SEARCH_DELAY_MS);
  const users = useUsers({
    q,
    isActive: status === '' ? undefined : status === 'true',
    appRole: role === '' ? undefined : role,
    page,
    pageSize: PAGE_SIZE,
  });

  const closeDialog = () => setDialog({ type: 'none' });
  const currentUserId = me.data?.id ?? '';
  const totalPages = users.data ? Math.max(1, Math.ceil(users.data.total / users.data.pageSize)) : 1;

  const onReactivate = (user: UserDetail) =>
    reactivate.mutate(
      { id: user.id },
      {
        onSuccess: () => toast.success(`${user.name} was reactivated.`),
        onError: (err) => toast.error(userActionErrorMessage(err)),
      },
    );

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">Users</h1>
        <Button onClick={() => setDialog({ type: 'create' })}>New user</Button>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div className="flex min-w-[12rem] flex-1 flex-col gap-1.5">
          <Label htmlFor="user-search">Search users</Label>
          <Input
            id="user-search"
            type="search"
            placeholder="Name or email"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <div className="flex w-40 flex-col gap-1.5">
          <Label htmlFor="user-status">Status</Label>
          <Select
            id="user-status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as '' | 'true' | 'false');
              setPage(1);
            }}
          >
            <option value="">All</option>
            <option value="true">Active</option>
            <option value="false">Inactive</option>
          </Select>
        </div>
        <div className="flex w-40 flex-col gap-1.5">
          <Label htmlFor="user-role">Role</Label>
          <Select
            id="user-role"
            value={role}
            onChange={(e) => {
              setRole(e.target.value as '' | AppRole);
              setPage(1);
            }}
          >
            <option value="">All</option>
            <option value="ADMIN">Admin</option>
            <option value="MEMBER">Member</option>
          </Select>
        </div>
      </div>

      {users.isError && (
        <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          Could not load users.{' '}
          <button className="underline" onClick={() => void users.refetch()}>
            Try again
          </button>
        </p>
      )}

      {users.data && (
        <>
          {users.data.items.length === 0 ? (
            <p className="py-8 text-center text-muted-foreground">No users match.</p>
          ) : (
            <UsersTable
              users={users.data.items}
              currentUserId={currentUserId}
              busyUserId={reactivate.isPending ? reactivate.variables?.id : undefined}
              onEdit={(user) => setDialog({ type: 'edit', user })}
              onResetPassword={(user) => setDialog({ type: 'reset', user })}
              onDeactivate={(user) => setDialog({ type: 'deactivate', user })}
              onReactivate={onReactivate}
            />
          )}
          <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
            <span>
              {users.data.total} {users.data.total === 1 ? 'user' : 'users'} · Page {users.data.page} of{' '}
              {totalPages}
            </span>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        </>
      )}
      {users.isPending && <p className="py-8 text-center text-muted-foreground">Loading users…</p>}

      <CreateUserDialog open={dialog.type === 'create'} onOpenChange={(open) => !open && closeDialog()} />
      {dialog.type === 'edit' && (
        <EditUserDialog
          key={dialog.user.id}
          user={dialog.user}
          isSelf={dialog.user.id === currentUserId}
          onClose={closeDialog}
        />
      )}
      {dialog.type === 'reset' && (
        <ResetPasswordDialog key={dialog.user.id} user={dialog.user} onClose={closeDialog} />
      )}
      {dialog.type === 'deactivate' && (
        <DeactivateConfirm key={dialog.user.id} user={dialog.user} onClose={closeDialog} />
      )}
    </section>
  );
}
