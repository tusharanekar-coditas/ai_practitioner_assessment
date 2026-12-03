import type { UserDetail } from '@im/shared';
import { useNavigate } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useLogout } from '@/features/auth/hooks/useLogout';

const ROLE_LABEL = { ADMIN: 'Admin', MEMBER: 'Member' } as const;

/** Top-bar user menu: name and role badge, with Change password and Log out (spec section 8). */
export function UserMenu({ user }: { user: UserDetail }) {
  const navigate = useNavigate();
  const logout = useLogout();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="gap-2" aria-label={`User menu for ${user.name}`}>
          <span className="max-w-[10rem] truncate">{user.name}</span>
          <Badge variant={user.appRole === 'ADMIN' ? 'default' : 'secondary'}>
            {ROLE_LABEL[user.appRole]}
          </Badge>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel className="font-normal">
          <div className="font-medium">{user.name}</div>
          <div className="text-xs text-muted-foreground">{user.email}</div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => navigate('/account/password')}>Change password</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => logout.mutate()}>Log out</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
