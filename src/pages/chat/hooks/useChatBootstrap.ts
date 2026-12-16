import { useEffect, useRef } from 'react';
import { useAuthStore } from '../../../stores/authStore';
import { connectSocket, disconnectSocket } from '../../../services/chatSocket';

interface UseChatBootstrapOptions {
  activeGroupId: string;
  onGroupChange: () => void;
}

export function useChatBootstrap({
  activeGroupId,
  onGroupChange,
}: UseChatBootstrapOptions) {
  const user = useAuthStore((s) => s.user);
  const context = useAuthStore((s) => s.context);
  const syncAuthContext = useAuthStore((s) => s.syncAuthContext);
  const prevResolvedGroupIdRef = useRef<string | null>(null);
  const didInitialSyncRef = useRef(false);

  // One-time RBAC/CSRF refresh on login — do NOT re-sync on every workspace
  // switch (that used to race and snap activeGroupId back to the server default).
  useEffect(() => {
    if (!user || !context) return;
    if (didInitialSyncRef.current) return;
    didInitialSyncRef.current = true;
    void syncAuthContext().catch(() => {});
  }, [user, context, syncAuthContext]);

  useEffect(() => {
    if (!user || !context) return;
    const email = (user.email || '').trim();
    const gid = String(
      context.activeGroupId || user.groupId || user.groupID || activeGroupId || ''
    ).trim();
    if (!email || !gid) return;

    connectSocket(email, gid);

    if (
      prevResolvedGroupIdRef.current !== null &&
      prevResolvedGroupIdRef.current !== gid
    ) {
      onGroupChange();
    }
    prevResolvedGroupIdRef.current = gid;
  }, [user, context, activeGroupId, onGroupChange]);

  useEffect(() => {
    return () => {
      disconnectSocket();
    };
  }, []);
}
