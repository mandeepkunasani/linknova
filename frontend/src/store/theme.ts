import { create } from 'zustand';

type Theme = 'dark' | 'light';
const initial = (): Theme => (document.documentElement.classList.contains('dark') ? 'dark' : 'light');

export const useTheme = create<{ theme: Theme; toggle: () => void; set: (t: Theme) => void }>((set, get) => ({
  theme: initial(),
  set: (t) => {
    document.documentElement.classList.toggle('dark', t === 'dark');
    try {
      localStorage.setItem('ln-theme', t);
    } catch {
      /* storage unavailable */
    }
    set({ theme: t });
  },
  toggle: () => get().set(get().theme === 'dark' ? 'light' : 'dark'),
}));
