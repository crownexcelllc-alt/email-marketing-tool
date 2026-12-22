'use client';

import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import {
  meRequest,
  loginRequest,
  signupRequest,
  verifyOtpRequest,
  verifyLoginOtpRequest,
  resendOtpRequest,
} from '@/lib/api/auth';
import { clearAuthCookie, setAuthCookie } from '@/lib/auth/token-cookie';
import { AUTH_STORAGE_KEY } from '@/lib/constants/auth';
import type {
  AuthSession,
  AuthUser,
  LoginInput,
  LoginResponse,
  SignupInput,
  SignupOtpResponse,
} from '@/lib/types/auth';

interface AuthState {
  token: string | null;
  user: AuthUser | null;
  portalSession: AuthSession | null;
  hydrated: boolean;
  isLoading: boolean;
  setHydrated: (value: boolean) => void;
  initialize: () => Promise<void>;
  setSession: (input: AuthSession) => void;
  startWorkspaceSession: (input: AuthSession) => void;
  returnToPortal: () => void;
  clearSession: () => void;
  login: (input: LoginInput) => Promise<LoginResponse>;
  verifyLoginOtp: (email: string, code: string) => Promise<void>;
  signup: (input: SignupInput) => Promise<SignupOtpResponse>;
  verifySignupOtp: (email: string, code: string) => Promise<void>;
  resendSignupOtp: (email: string) => Promise<void>;
  fetchUser: () => Promise<AuthUser | null>;
  logout: () => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      token: null,
      user: null,
      portalSession: null,
      hydrated: false,
      isLoading: false,
      setHydrated: (value) => set({ hydrated: value }),
      initialize: async () => {
        const sessionToken = get().token;
        if (!sessionToken) {
          return;
        }

        setAuthCookie(sessionToken);
        if (get().user) {
          return;
        }

        try {
          set({ isLoading: true });
          await get().fetchUser();
        } catch {
          get().clearSession();
        } finally {
          set({ isLoading: false });
        }
      },
      setSession: ({ token, user }) => {
        set({ token, user, portalSession: null });
        setAuthCookie(token);
      },
      startWorkspaceSession: ({ token, user }) => {
        const current = get();
        const portalSession =
          current.portalSession ??
          (current.token && current.user ? { token: current.token, user: current.user } : null);
        set({ token, user, portalSession });
        setAuthCookie(token);
      },
      returnToPortal: () => {
        const portalSession = get().portalSession;
        if (!portalSession) return;
        set({
          token: portalSession.token,
          user: portalSession.user,
          portalSession: null,
        });
        setAuthCookie(portalSession.token);
      },
      clearSession: () => {
        clearAuthCookie();
        set({ token: null, user: null, portalSession: null });
      },
      login: async (input) => {
        set({ isLoading: true });
        try {
          return await loginRequest(input);
        } finally {
          set({ isLoading: false });
        }
      },
      verifyLoginOtp: async (email, code) => {
        set({ isLoading: true });
        try {
          const session = await verifyLoginOtpRequest({ email, code });
          get().setSession(session);
        } finally {
          set({ isLoading: false });
        }
      },
      signup: async (input) => {
        set({ isLoading: true });
        try {
          return await signupRequest(input);
        } finally {
          set({ isLoading: false });
        }
      },
      verifySignupOtp: async (email, code) => {
        set({ isLoading: true });
        try {
          const session = await verifyOtpRequest({ email, code });
          get().setSession(session);
        } finally {
          set({ isLoading: false });
        }
      },
      resendSignupOtp: async (email) => {
        set({ isLoading: true });
        try {
          await resendOtpRequest(email);
        } finally {
          set({ isLoading: false });
        }
      },
      fetchUser: async () => {
        if (!get().token) {
          return null;
        }

        const user = await meRequest();
        set({ user });
        return user;
      },
      logout: () => {
        get().clearSession();
      },
    }),
    {
      name: AUTH_STORAGE_KEY,
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        token: state.token,
        user: state.user,
        portalSession: state.portalSession,
      }),
      onRehydrateStorage: () => (state) => {
        state?.setHydrated(true);
      },
    },
  ),
);

export const getAuthAccessToken = (): string | null => useAuthStore.getState().token;
export const getAuthWorkspaceId = (): string | undefined => useAuthStore.getState().user?.workspaceId;
export const clearAuthSession = (): void => useAuthStore.getState().clearSession();
