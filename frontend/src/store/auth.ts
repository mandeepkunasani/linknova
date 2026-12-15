import { create } from 'zustand';
import type { Plan, PlanLimits, User } from '../lib/types';

interface Session {
  accessToken?: string;
  user: User;
  plan: Plan;
  limits: PlanLimits;
}

interface AuthState {
  status: 'loading' | 'authed' | 'guest';
  accessToken: string | null;
  user: User | null;
  plan: Plan;
  limits: PlanLimits | null;
  setSession: (s: Session) => void;
  clear: () => void;
}

export const useAuth = create<AuthState>((set) => ({
  status: 'loading',
  accessToken: null,
  user: null,
  plan: 'FREE',
  limits: null,
  setSession: (s) => set((prev) => ({ status: 'authed', accessToken: s.accessToken ?? prev.accessToken, user: s.user, plan: s.plan, limits: s.limits })),
  clear: () => set({ status: 'guest', accessToken: null, user: null, plan: 'FREE', limits: null }),
}));
