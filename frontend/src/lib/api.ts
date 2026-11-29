import axios from 'axios';
import { href } from './nav';
import { useAuthStore } from '@/store/authStore';

const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';

// Онлайн пишется в локальный API (bot.db), когда он поднят через туннель.
// Пока адрес не задан — используем обычный Worker API как раньше.
const PRESENCE_API_URL = (import.meta.env.VITE_PRESENCE_API_URL || '').replace(/\/$/, '') || API_BASE_URL;

// Безопасный массив для рендера списков: API иногда отдает не-массив
export const asArray = (v: any): any[] => (Array.isArray(v) ? v : []);

export const api = axios.create({
  baseURL: API_BASE_URL,
  // Без таймаута браузер держит упавшее соединение минутами (браузерный
  // дефолт — до 5+ минут), и страница висит в «Загрузка...».
  //20 с: первый «холодный» коннект к workers.dev укладывается, зависший — нет.
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Один refresh на всех параллельных запросов (иначе 6 запросов с 403
// порождают 6 одинаковых /auth/refresh — stampede).
let refreshPromise: Promise<{ access_token: string; refresh_token: string }> | null = null;
let leavingToLogin = false;

// За сколько секунд до exp начинать обновлять токен. Иначе последний запрос
// перед истечением улетает уже с мертвым токеном и получает 403.
export const REFRESH_AHEAD_MS = 2 * 60 * 1000;

export function accessTokenExpiry(): number {
  const token = localStorage.getItem('access_token');
  if (!token) return 0;
  try {
    const payload = JSON.parse(
      atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))
    );
    return Number(payload.exp || 0) * 1000;
  } catch {
    return 0;
  }
}

function tokenExpiring(): boolean {
  const exp = accessTokenExpiry();
  return !exp || exp - Date.now() <= REFRESH_AHEAD_MS;
}

export function forceLogout(reason = 'expired'): void {
  if (leavingToLogin) return;
  leavingToLogin = true;
  try { useAuthStore.getState().logout(); } catch { /* store ещё не смонтирован */ }
  localStorage.removeItem('access_token');
  localStorage.removeItem('refresh_token');
  const target = href(`/login?reason=${encodeURIComponent(reason)}`);
  if (window.location.href.includes('#/login')) return;
  window.location.replace(target);
}

export function refreshAccessToken(): Promise<{ access_token: string; refresh_token: string }> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      const refreshToken = localStorage.getItem('refresh_token');
      if (!refreshToken) throw new Error('No refresh token');
      const { data } = await axios.post(`${API_BASE_URL}/auth/refresh`, {
        refresh_token: refreshToken,
      });
      localStorage.setItem('access_token', data.access_token);
      localStorage.setItem('refresh_token', data.refresh_token);
      // Держим Zustand в синхроне: иначе persist подсунет старый токен
      // при следующей гидрации и сессия снова «умрет» через час.
      useAuthStore.setState({
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
      });
      leavingToLogin = false;
      return data;
    })().catch((e) => {
      forceLogout('expired');
      throw e;
    }).finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

// Перед каждым запросом: если токен вот-вот истечет — обновляем его
// молча, чтобы API вообще не увидел просроченный токен и не отдал 403.
api.interceptors.request.use(async (config) => {
  if ((config.url || '').includes('/auth/refresh')) return config;
  const token = localStorage.getItem('access_token');
  if (token && tokenExpiring()) {
    const data = await refreshAccessToken();
    config.headers.Authorization = `Bearer ${data.access_token}`;
  } else if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    // Ответ на сам /auth/refresh обрабатывает вызывающий код (он же выведет
    // пользователя), иначе получаем рекурсию.
    if ((originalRequest?.url || '').includes('/auth/refresh')) {
      return Promise.reject(error);
    }

    const status = error.response?.status;
    // 403 у валидного токена — реальный отказ в правах, refresh его не лечит.
    // 403 у просроченного — это и есть «долго сидел в сессии».
    const expired = status === 401 || (status === 403 && tokenExpiring());
    if (expired && !originalRequest._retry) {
      originalRequest._retry = true;
      const data = await refreshAccessToken();
      originalRequest.headers.Authorization = `Bearer ${data.access_token}`;
      return api(originalRequest);
    }
    if (status === 401) forceLogout('expired');

    return Promise.reject(error);
  }
);

// Auth API
export const authApi = {
  ownerLogin: (email: string, password: string) =>
    api.post('/auth/owner/login', { email, password }),

  getDiscordOAuthUrl: (guildId?: string) =>
    api.get('/auth/discord/url', { params: { guild_id: guildId } }),

  discordCallback: (code: string, guildId?: string) =>
    api.post('/auth/discord/callback', { code, guild_id: guildId }),

  refreshToken: (refreshToken: string) =>
    api.post('/auth/refresh', { refresh_token: refreshToken }),

  switchGuild: (guildId: string) =>
    api.post('/auth/switch', { guild_id: guildId }),

  getCurrentUser: () => api.get('/auth/me'),

  familyStatus: () => api.get('/auth/family-status'),
};

// Активные сессии панели (heartbeat раз в 45 сек)
export const presenceApi = {
  ping: (guildId: string) => api.post(`${PRESENCE_API_URL}/guilds/${guildId}/presence/ping`, {}),
  list: (guildId: string, limit = 200) =>
    api.get(`${PRESENCE_API_URL}/guilds/${guildId}/presence`, { params: { limit } }),
};

// Guilds API
export const guildsApi = {
  list: () => api.get('/guilds'),
  get: (guildId: string) => api.get(`/guilds/${guildId}`),
  getSettings: (guildId: string) => api.get(`/guilds/${guildId}/settings`),
  updateSettings: (guildId: string, settings: Record<string, string>) =>
    api.put(`/guilds/${guildId}/settings`, { settings }),
  getModules: (guildId: string) => api.get(`/guilds/${guildId}/modules`),
  toggleModule: (guildId: string, moduleName: string, isEnabled: boolean) =>
    api.put(`/guilds/${guildId}/modules/${moduleName}`, null, {
      params: { is_enabled: isEnabled },
    }),
  discordRoles: (guildId: string) => api.get(`/guilds/${guildId}/discord-roles`),
  discordMembers: (guildId: string) => api.get(`/guilds/${guildId}/discord-members`),
  leaderboard: (guildId: string) => api.get(`/guilds/${guildId}/leaderboard`),
  family: (guildId: string) => api.get(`/guilds/${guildId}/family`),
  dashboard: (guildId: string) => api.get(`/guilds/${guildId}/dashboard`),
  discordChannels: (guildId: string) => api.get(`/guilds/${guildId}/discord-channels`),
  botLogs: (guildId: string, limit = 100) =>
    api.get(`/guilds/${guildId}/bot-logs`, { params: { limit } }),
  actionLogs: (guildId: string, limit = 100) =>
    api.get(`/guilds/${guildId}/action-logs`, { params: { limit } }),
};

// Contracts API
export const contractsApi = {
  create: (guildId: string, data: { contract_type: string; price?: number; nickname?: string; details?: Record<string, any> }) =>
    api.post(`/guilds/${guildId}/contracts/`, data),
  createMultipart: async (guildId: string, form: FormData) => {
    const base = api.defaults.baseURL || '';
    const token = localStorage.getItem('access_token');
    const resp = await fetch(`${base}/guilds/${guildId}/contracts/`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: form,
    });
    if (!resp.ok) {
      const data = await resp.json().catch(() => ({}));
      const err: any = new Error((data as any).error || 'Ошибка отправки');
      err.response = { data };
      throw err;
    }
    return { data: await resp.json() };
  },
  list: (guildId: string, params?: any) =>
    api.get(`/guilds/${guildId}/contracts/`, { params }),
  get: (guildId: string, contractId: number) =>
    api.get(`/guilds/${guildId}/contracts/${contractId}`),
  claim: (guildId: string, contractId: number) =>
    api.post(`/guilds/${guildId}/contracts/${contractId}/claim`),
  claimAccess: (guildId: string) =>
    api.get(`/guilds/${guildId}/contracts/claim-access`),
  update: (guildId: string, contractId: number, data: any) =>
    api.put(`/guilds/${guildId}/contracts/${contractId}`, data),
  delete: (guildId: string, contractId: number, reason: string) =>
    api.delete(`/guilds/${guildId}/contracts/${contractId}`, { data: { reason } }),
  manageAccess: (guildId: string) =>
    api.get(`/guilds/${guildId}/contracts/manage-access`),
  stats: (guildId: string) => api.get(`/guilds/${guildId}/contracts/stats`),
};

// Активация контрактов и КД (источник истины — D1 через Worker)
export const activationsApi = {
  list: (guildId: string, params?: any) =>
    api.get(`/guilds/${guildId}/contract-activations`, { params }),
  config: (guildId: string) =>
    api.get(`/guilds/${guildId}/contract-activations/config`),
  activate: (guildId: string, data: { contract_type: string; discord_id?: string; note?: string }) =>
    api.post(`/guilds/${guildId}/contract-activations/activate`, data),
  complete: (guildId: string, data: { id?: number; contract_type?: string; discord_id?: string }) =>
    api.post(`/guilds/${guildId}/contract-activations/complete`, data),
  submitPersonal: (guildId: string, contractType: string) =>
    api.post(`/guilds/${guildId}/contract-activations/submit-personal`, { contract_type: contractType }),
  remind: (guildId: string, id: number) =>
    api.post(`/guilds/${guildId}/contract-activations/remind`, { id }),
  reset: (guildId: string, id: number) =>
    api.post(`/guilds/${guildId}/contract-activations/reset`, { id }),
  editCooldown: (guildId: string, id: number, hours: number, minutes: number, discordId?: string) =>
    api.post(`/guilds/${guildId}/contract-activations/edit-cooldown`, {
      id, hours, minutes, discord_id: discordId || undefined,
    }),
};

// Users API
export const usersApi = {
  getMe: (guildId: string) => api.get(`/guilds/${guildId}/users/me`),
  get: (guildId: string, discordId: string) =>
    api.get(`/guilds/${guildId}/users/${discordId}`),
  getStats: (guildId: string, discordId: string) =>
    api.get(`/guilds/${guildId}/users/${discordId}/stats`),
  list: (guildId: string) => api.get(`/guilds/${guildId}/users/`),
  setMyStatic: (guildId: string, value: string) =>
    api.put(`/guilds/${guildId}/users/me`, { static: value }),
};

export const KICK_LABELS: Record<string, string> = {
  kicked: 'Кик выполнен и подтверждён',
  protected: 'Кик пропущен — создатель сервера',
  not_on_server: 'Участника уже нет на сервере',
  forbidden: 'Не хватает прав на кик',
  failed: 'Discord отказал в кике',
  verify_failed: 'Кик запрошен, но участник остался',
  error: 'Ошибка кика',
};

// Applications API
export const applicationsApi = {
  availableGuilds: () => api.get('/guilds/applications/available-guilds'),
  list: (guildId: string, status?: string) =>
    api.get(`/guilds/${guildId}/applications`, { params: { status } }),
  get: (guildId: string, id: number) =>
    api.get(`/guilds/${guildId}/applications/${id}`),
  create: (guildId: string, answers: Record<string, string>, channelId?: string) =>
    api.post(`/guilds/${guildId}/applications`, { answers, channel_id: channelId }),
  claim: (guildId: string, id: number) =>
    api.post(`/guilds/${guildId}/applications/${id}/claim`),
  decide: (guildId: string, id: number, accepted: boolean, reason?: string) =>
    api.post(`/guilds/${guildId}/applications/${id}/decide`, { accepted, reason }),
  delete: (guildId: string, id: number, reason?: string) =>
    api.post(`/guilds/${guildId}/applications/${id}/delete`, { reason }),
  messages: (guildId: string, id: number) =>
    api.get(`/guilds/${guildId}/applications/${id}/messages`),
  postMessage: (guildId: string, id: number, content: string) =>
    api.post(`/guilds/${guildId}/applications/${id}/messages`, { content }),
};

// Reports API
export const reportsApi = {
  listBonus: (guildId: string, params?: any) =>
    api.get(`/guilds/${guildId}/reports/bonus`, { params }),
  getBonus: (guildId: string, reportId: number) =>
    api.get(`/guilds/${guildId}/reports/bonus/${reportId}`),
  approveBonus: (guildId: string, reportId: number, data: any) =>
    api.put(`/guilds/${guildId}/reports/bonus/${reportId}/approve`, data),
  listPromotion: (guildId: string, params?: any) =>
    api.get(`/guilds/${guildId}/reports/promotion`, { params }),
};

// Promotion reports API (повышения по семейным/личным контрактам)
export const promotionsApi = {
  list: (guildId: string, params?: any) =>
    api.get(`/guilds/${guildId}/promotion-reports`, { params }),
  get: (guildId: string, id: number) =>
    api.get(`/guilds/${guildId}/promotion-reports/${id}`),
  progress: (guildId: string) =>
    api.get(`/guilds/${guildId}/promotion-progress`),
  credits: (guildId: string, params?: any) =>
    api.get(`/guilds/${guildId}/promotion-credits`, { params }),
  submit: (guildId: string, systemType: 'main' | 'alt') =>
    api.post(`/guilds/${guildId}/promotion-reports`, { system_type: systemType }),
  claim: (guildId: string, id: number) =>
    api.post(`/guilds/${guildId}/promotion-reports/${id}/claim`),
  approve: (guildId: string, id: number) =>
    api.post(`/guilds/${guildId}/promotion-reports/${id}/approve`),
  reject: (guildId: string, id: number, reason: string) =>
    api.post(`/guilds/${guildId}/promotion-reports/${id}/reject`, { reason }),
};

// Permissions API
export const permissionsApi = {
  list: (guildId: string) =>
    api.get(`/guilds/${guildId}/permissions`),
  assign: (guildId: string, discordId: string, role: string) =>
    api.post(`/guilds/${guildId}/permissions`, { discord_id: discordId, role }),
  remove: (guildId: string, discordId: string) =>
    api.delete(`/guilds/${guildId}/permissions/${discordId}`),
  getMyRole: (guildId: string) =>
    api.get(`/guilds/${guildId}/permissions/me`),
};

// Showcase API (публичная витрина серверов)
export const showcaseApi = {
  list: (all = false) => api.get('/showcase', { params: all ? { all: 1 } : {} }),
  create: (data: any) => api.post('/showcase', data),
  update: (id: number, data: any) => api.put(`/showcase/${id}`, data),
  remove: (id: number) => api.delete(`/showcase/${id}`),
};

// Bonus API
export const bonusApi = {
  list: (guildId: string, params?: any) =>
    api.get(`/guilds/${guildId}/bonus`, { params }),
  preview: (guildId: string) =>
    api.get(`/guilds/${guildId}/bonus/preview`),
  submit: (guildId: string, data?: { week_start?: string; week_end?: string; recipient_discord_id?: string }) =>
    api.post(`/guilds/${guildId}/bonus`, data || {}),
  overview: (guildId: string, params?: { week_start?: string; week_end?: string; all?: number }) =>
    api.get(`/guilds/${guildId}/bonus/overview`, { params }),
  approve: (guildId: string, id: number) =>
    api.put(`/guilds/${guildId}/bonus/${id}/approve`),
  reject: (guildId: string, id: number, reason?: string) =>
    api.put(`/guilds/${guildId}/bonus/${id}/reject`, { reason }),
  access: (guildId: string) =>
    api.get(`/guilds/${guildId}/bonus/access`),
};

// Panels API (постинг панелей в Discord с сайта)
export const panelsApi = {
  enqueue: (data: {
    guild_id: string;
    panel_type: string;
    channel_id: string;
    title?: string;
    description?: string;
    image_url?: string;
  }) => api.post('/panels/tasks', data),
  tasks: (guildId?: string) =>
    api.get('/panels/tasks', { params: guildId ? { guild_id: guildId } : {} }),
};

// Ranks API
export const ranksApi = {
  list: (guildId: string) => api.get(`/guilds/${guildId}/ranks`),
  create: (guildId: string, data: { name: string; role_id?: string; sort_order?: number }) =>
    api.post(`/guilds/${guildId}/ranks`, data),
  update: (guildId: string, id: number, data: { name?: string; role_id?: string | null; sort_order?: number }) =>
    api.put(`/guilds/${guildId}/ranks/${id}`, data),
  remove: (guildId: string, id: number) =>
    api.delete(`/guilds/${guildId}/ranks/${id}`),
  requirements: (guildId: string) => api.get(`/guilds/${guildId}/requirements`),
  saveRequirements: (guildId: string, data: { main?: any[]; alt?: any[] }) =>
    api.put(`/guilds/${guildId}/requirements`, data),
};

// Prices API
export const pricesApi = {
  list: () => api.get('/prices'),
  save: (items: Record<string, number>) => api.put('/prices', { items }),
};

export default api;
