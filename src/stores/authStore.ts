import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type {
  AuthState,
  UserDetails,
  AuthContextPayload,
  UserProfilePreferences,
} from '../types/auth';
import { defaultUserPreferences } from '../types/auth';
import { applyActiveGroupToContext } from '../core/rbac/capabilities';
import { hasActiveSession } from '../utils/session';
import { clearCsrfToken } from '../utils/csrf';

let authContextSyncInflight: Promise<boolean> | null = null;

/** Resolves when Zustand persist + optional refreshSession have finished. */
export function waitForAuthInit(): Promise<void> {
  const { isInitialized, isRefreshingSession } = useAuthStore.getState();
  if (isInitialized && !isRefreshingSession) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const unsub = useAuthStore.subscribe((state) => {
      if (state.isInitialized && !state.isRefreshingSession) {
        unsub();
        resolve();
      }
    });
  });
}

function groupIdInList(groups: AuthContextPayload['groups'] | undefined, groupId: string | null | undefined) {
  const wanted = String(groupId || '').trim();
  if (!wanted || !groups?.length) return false;
  return groups.some((g) => String(g.groupId) === wanted);
}

/**
 * Prefer the client's selected workspace over the server default when the
 * selection is still valid for this org.
 */
export function mergeAuthContext(
  incoming: AuthContextPayload,
  current: AuthContextPayload | null,
  preferredActiveGroupId?: string | null
): AuthContextPayload {
  const selectedId =
    String(preferredActiveGroupId || current?.activeGroupId || '').trim() || null;
  if (selectedId && groupIdInList(incoming.groups, selectedId)) {
    return applyActiveGroupToContext(incoming, selectedId);
  }
  // Company admin may select a workspace id before groups list hydrates; keep it.
  if (selectedId && incoming.orgRole === 'COMPANY_ADMIN') {
    return applyActiveGroupToContext(incoming, selectedId);
  }
  return incoming;
}

interface AuthActions {
  setAuth: (user: UserDetails, context: AuthContextPayload) => void;
  logout: () => Promise<void>;
  refreshSession: () => Promise<boolean>;
  /** Fetch latest RBAC context once (deduped); keeps profile from store. */
  syncAuthContext: () => Promise<boolean>;
  setActiveGroup: (groupId: string) => void;
  updateContext: (context: AuthContextPayload) => void;
  updateUser: (
    partial: Partial<Omit<UserDetails, 'preferences'>> & {
      preferences?: Partial<UserProfilePreferences>;
    }
  ) => void;
}

export const useAuthStore = create<AuthState & AuthActions>()(
  persist(
    (set, get) => ({
      token: null,
      user: null,
      context: null,
      preferredActiveGroupId: null,
      isInitialized: false,
      isRefreshingSession: false,

      setAuth: (user, context) => {
        const preferred = get().preferredActiveGroupId;
        const merged = mergeAuthContext(context, null, preferred);
        set({
          token: null,
          user,
          context: merged,
          preferredActiveGroupId: merged.activeGroupId,
          isInitialized: true,
          isRefreshingSession: false,
        });
      },

      logout: async () => {
        try {
          const { authApi } = await import('../services/authApi');
          await authApi.logout();
        } catch {
          // Clear local state even if server call fails
        }
        clearCsrfToken();
        try {
          // Global upload/dedup state (file names, matched-document metadata,
          // pre-minted document "claim" ids) must not survive into the next
          // session on this browser — UploadToastPanel/DedupReviewHost render
          // unconditionally outside the auth gate.
          const { useUploadStore } = await import('./uploadStore');
          useUploadStore.setState({ jobs: [] });
        } catch {
          // best effort
        }
        set({
          token: null,
          user: null,
          context: null,
          preferredActiveGroupId: null,
          isInitialized: true,
          isRefreshingSession: false,
        });
      },

      syncAuthContext: async () => {
        const state = get();
        if (!hasActiveSession(state.user, state.context)) return false;
        if (authContextSyncInflight) return authContextSyncInflight;
        authContextSyncInflight = (async () => {
          const { authApi } = await import('../services/authApi');
          const incoming = await authApi.fetchAuthContext();
          if (!incoming) return false;
          set((state) => {
            const merged = mergeAuthContext(
              incoming,
              state.context,
              state.preferredActiveGroupId
            );
            return {
              context: merged,
              preferredActiveGroupId: merged.activeGroupId,
            };
          });
          return true;
        })().finally(() => {
          authContextSyncInflight = null;
        });
        return authContextSyncInflight;
      },

      refreshSession: async () => {
        const state = get();
        set({ isRefreshingSession: true });
        try {
          if (!state.user?.email) {
            set({
              token: null,
              user: null,
              context: null,
              preferredActiveGroupId: null,
              isInitialized: true,
            });
            return false;
          }
          const { authApi } = await import('../services/authApi');
          const session = await authApi.fetchSession(state.user);
          if (!session) {
            set({
              token: null,
              user: null,
              context: null,
              preferredActiveGroupId: null,
              isInitialized: true,
            });
            return false;
          }
          const preferred = get().preferredActiveGroupId;
          const merged = mergeAuthContext(session.context, null, preferred);
          set({
            token: null,
            user: session.user,
            context: merged,
            preferredActiveGroupId: merged.activeGroupId,
            isInitialized: true,
          });
          return true;
        } catch {
          set({
            token: null,
            user: null,
            context: null,
            preferredActiveGroupId: null,
            isInitialized: true,
          });
          return false;
        } finally {
          set({ isRefreshingSession: false });
        }
      },

      setActiveGroup: (groupId) =>
        set((state) => {
          const wanted = String(groupId || '').trim();
          if (!wanted) return state;
          if (!state.context) {
            return { preferredActiveGroupId: wanted };
          }
          return {
            preferredActiveGroupId: wanted,
            context: applyActiveGroupToContext(state.context, wanted),
          };
        }),

      updateContext: (context) =>
        set((state) => {
          const merged = mergeAuthContext(context, state.context, state.preferredActiveGroupId);
          return {
            context: merged,
            preferredActiveGroupId: merged.activeGroupId,
            isInitialized: true,
            isRefreshingSession: false,
          };
        }),

      updateUser: (partial) =>
        set((state) => {
          if (!state.user) return state;
          const u = state.user;
          const { preferences: prefIn, ...rest } = partial;
          const next: UserDetails = { ...u, ...rest };
          if (prefIn) {
            next.preferences = { ...defaultUserPreferences(), ...u.preferences, ...prefIn };
          }
          return { user: next };
        }),
    }),
    {
      name: 'alonix-auth-storage-v2',
      partialize: (state) => ({
        sessionEmail: state.user?.email ?? null,
        sessionUserId: state.user?.id || state.user?._id || null,
        preferredActiveGroupId: state.preferredActiveGroupId ?? state.context?.activeGroupId ?? null,
      }),
      merge: (persisted, current) => {
        const p = persisted as {
          sessionEmail?: string | null;
          sessionUserId?: string | null;
          preferredActiveGroupId?: string | null;
        };
        const email = p?.sessionEmail;
        const preferred =
          typeof p?.preferredActiveGroupId === 'string' && p.preferredActiveGroupId.trim()
            ? p.preferredActiveGroupId.trim()
            : null;
        if (!email) {
          return {
            ...current,
            preferredActiveGroupId: null,
            isInitialized: true,
            isRefreshingSession: false,
          };
        }
        const sessionUserId = String(p?.sessionUserId || '').trim();
        return {
          ...current,
          user: {
            email,
            username: email,
            ...(sessionUserId ? { id: sessionUserId, _id: sessionUserId } : {}),
          },
          context: null,
          preferredActiveGroupId: preferred,
          isInitialized: false,
          isRefreshingSession: true,
        };
      },
      onRehydrateStorage: () => (state) => {
        if (state?.user?.email) {
          void state.refreshSession();
        } else if (state) {
          state.isInitialized = true;
          state.isRefreshingSession = false;
        }
      },
    }
  )
);
