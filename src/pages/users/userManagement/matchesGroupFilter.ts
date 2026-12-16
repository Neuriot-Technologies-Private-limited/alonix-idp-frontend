import type { User } from '../../../services/userService';

/** Group dropdown filter. A user can belong to several groups, so match on any of them. */
export function matchesGroupFilter(
  user: Pick<User, 'groupID' | 'workspaces' | 'pendingInvites'>,
  groupId: string
): boolean {
  if (groupId === 'All') return true;
  return (
    String(user.groupID) === groupId ||
    Boolean(user.workspaces?.some((w) => String(w.groupId) === groupId)) ||
    Boolean(user.pendingInvites?.some((p) => String(p.groupId) === groupId))
  );
}
