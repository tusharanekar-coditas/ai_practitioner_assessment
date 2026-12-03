import type { UserDetail } from '@im/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

interface UsersTableProps {
  users: UserDetail[];
  /** ID of the logged-in Admin: their own row has deactivate and reset-password disabled (AU-R14). */
  currentUserId: string;
  /** ID of a user whose reactivation is running. */
  busyUserId?: string;
  onEdit: (user: UserDetail) => void;
  onResetPassword: (user: UserDetail) => void;
  onDeactivate: (user: UserDetail) => void;
  onReactivate: (user: UserDetail) => void;
}

/** Shown in the viewer's local time zone (NFR-6). */
export function formatLastLogin(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString() : 'Never';
}

export function UsersTable({
  users,
  currentUserId,
  busyUserId,
  onEdit,
  onResetPassword,
  onDeactivate,
  onReactivate,
}: UsersTableProps) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Email</TableHead>
          <TableHead>Role</TableHead>
          <TableHead>Active</TableHead>
          <TableHead>Last login</TableHead>
          <TableHead>
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {users.map((user) => {
          const isSelf = user.id === currentUserId;
          return (
            <TableRow key={user.id} data-testid={`user-row-${user.id}`}>
              <TableCell className="font-medium">
                {user.name}
                {isSelf && <span className="ml-2 text-xs text-muted-foreground">(you)</span>}
                {user.mustChangePassword && (
                  <Badge variant="outline" className="ml-2">
                    Temporary password
                  </Badge>
                )}
              </TableCell>
              <TableCell>{user.email}</TableCell>
              <TableCell>
                <Badge variant={user.appRole === 'ADMIN' ? 'default' : 'secondary'}>
                  {user.appRole === 'ADMIN' ? 'Admin' : 'Member'}
                </Badge>
              </TableCell>
              <TableCell>
                <Badge variant={user.isActive ? 'outline' : 'destructive'}>
                  {user.isActive ? 'Active' : 'Inactive'}
                </Badge>
              </TableCell>
              <TableCell>{formatLastLogin(user.lastLoginAt)}</TableCell>
              <TableCell>
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="outline" onClick={() => onEdit(user)}>
                    Edit
                  </Button>
                  <Button size="sm" variant="outline" disabled={isSelf} onClick={() => onResetPassword(user)}>
                    Reset password
                  </Button>
                  {user.isActive ? (
                    <Button size="sm" variant="outline" disabled={isSelf} onClick={() => onDeactivate(user)}>
                      Deactivate
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busyUserId === user.id}
                      onClick={() => onReactivate(user)}
                    >
                      Reactivate
                    </Button>
                  )}
                </div>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
