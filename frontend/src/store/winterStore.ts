import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface WinterState {
  enabled: boolean;
  toggle: () => void;
  setEnabled: (value: boolean) => void;
}

/**
 * Зимний вайб (снег + огоньки). Включён по умолчанию, состояние живёт в
 * localStorage и не зависит от темы — можно выключить в любом режиме.
 */
export const useWinterStore = create<WinterState>()(
  persist(
    (set) => ({
      enabled: true,
      toggle: () => set((s) => ({ enabled: !s.enabled })),
      setEnabled: (value) => set({ enabled: value }),
    }),
    { name: 'winter-vibe' },
  ),
);

export function applyWinterClass(enabled: boolean) {
  document.documentElement.classList.toggle('winter', enabled);
}
