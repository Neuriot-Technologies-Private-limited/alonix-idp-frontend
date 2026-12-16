import type { QueryClient } from '@tanstack/react-query';

/**
 * After TopNav workspace switch, drop caches that are scoped to activeGroupId
 * (or that send X-Group-Id). Query keys that already include the group id will
 * also miss-cache naturally; this forces a clean refetch for the new workspace.
 */
export function invalidateWorkspaceScopedQueries(queryClient: QueryClient): void {
  void queryClient.invalidateQueries({ queryKey: ['dashboard-state'] });
  void queryClient.invalidateQueries({ queryKey: ['pipeline-documents'] });
  void queryClient.invalidateQueries({ queryKey: ['chat-sessions'] });
  void queryClient.invalidateQueries({ queryKey: ['chat-history'] });
  void queryClient.invalidateQueries({ queryKey: ['my-chat-sessions-count'] });
  void queryClient.invalidateQueries({ queryKey: ['group-mailbox'] });
  void queryClient.invalidateQueries({ queryKey: ['group-detail'] });
}
