import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface User {
  user_type: 'owner' | 'discord';
  email?: string;
  discord_id?: string;
  username?: string;
  global_name?: string | null;
  avatar?: string | null;
  guild_id?: string;
  role: 'owner' | 'admin' | 'recruiter' | 'user' | 'stranger';
}

interface AuthState {
  user: User | null;
  accessToken: string | null;
  refreshToken: string | null;
  isAuthenticated: boolean;
  login: (accessToken: string, refreshToken: string, user: User) => void;
  logout: () => void;
  updateUser: (user: User) => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: null,
      accessToken: null,
      refreshToken: null,
      isAuthenticated: false,
      login: (accessToken, refreshToken, user) => {
        localStorage.setItem('access_token', accessToken);
        localStorage.setItem('refresh_token', refreshToken);
        set({ user, accessToken, refreshToken, isAuthenticated: true });
      },
      logout: () => {
        localStorage.removeItem('access_token');
        localStorage.removeItem('refresh_token');
        set({ user: null, accessToken: null, refreshToken: null, isAuthenticated: false });
      },
      updateUser: (user) => set({ user }),
    }),
    {
      name: 'auth-storage',
      // Persist хранит user отдельно от localStorage-токенов. После
      // /auth/switch или /auth/refresh они могут разойтись: токен уже с
      // новой гильдией, а в store — старая. Компоненты читают guild_id из
      // store и шлют запросы не туда → 403 от requireAuth. Сверяем с JWT
      // прямо при гидрации (синхронно, ДО первого рендера).
      merge: (persisted, current) => {
        const merged = { ...current, ...(persisted as Partial<AuthState>) } as AuthState;
        const token = merged.accessToken || localStorage.getItem('access_token');
        if (token && merged.user) {
          try {
            const payload = JSON.parse(
              atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))
            );
            if (payload.guild_id !== undefined) {
              merged.user = { ...merged.user, guild_id: payload.guild_id };
            }
            if (payload.role) {
              merged.user = { ...merged.user, role: payload.role };
            }
            if (payload.username !== undefined) {
              merged.user = { ...merged.user, username: payload.username };
            }
            if (payload.global_name !== undefined) {
              merged.user = { ...merged.user, global_name: payload.global_name };
            }
            if (payload.avatar !== undefined) {
              merged.user = { ...merged.user, avatar: payload.avatar };
            }
          } catch {
            // Битый токен — пропускаем, его всё равно заменит refresh.
          }
        }
        return merged;
      },
    }
  )
);
