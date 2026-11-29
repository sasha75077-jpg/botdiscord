import { useEffect, useState } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAuthStore } from '@/store/authStore';
import {
  authApi,
  presenceApi,
  accessTokenExpiry,
  refreshAccessToken,
  forceLogout,
  REFRESH_AHEAD_MS,
} from '@/lib/api';
import ErrorBoundary from '@/components/ErrorBoundary';

// Pages
import LoginPage from '@/pages/LoginPage';
import DiscordCallbackPage from '@/pages/DiscordCallbackPage';
import OwnerDashboard from '@/pages/owner/Dashboard';
import OwnerSettingsPage from '@/pages/owner/SettingsPage';
import RolesPage from '@/pages/RolesPage';
import ActionLogsPage from '@/pages/ActionLogsPage';
import OnlineUsersPage from '@/pages/OnlineUsersPage';
import ShowcasePage from '@/pages/ShowcasePage';
import ShowcaseManagePage from '@/pages/owner/ShowcaseManagePage';
import AdminDashboard from '@/pages/admin/Dashboard';
import UserDashboard from '@/pages/user/Dashboard';
import NewContractPage from '@/pages/contracts/NewContractPage';
import NewApplicationPage from '@/pages/applications/NewApplicationPage';
import ApplicationsPage from '@/pages/applications/ApplicationsPage';
import ApplicationDetailPage from '@/pages/applications/ApplicationDetailPage';
import ContractsPage from '@/pages/contracts/ContractsPage';
import ContractDetailPage from '@/pages/contracts/ContractDetailPage';
import UsersPage from '@/pages/admin/UsersPage';
import NotificationsPage from '@/pages/admin/NotificationsPage';
import PanelsPage from '@/pages/admin/PanelsPage';
import PricesPage from '@/pages/PricesPage';
import BonusPage from '@/pages/BonusPage';
import ProfilePage from '@/pages/ProfilePage';
import RanksPage from '@/pages/RanksPage';
import LeaderboardPage from '@/pages/LeaderboardPage';
import ActivationsPage from '@/pages/admin/ActivationsPage';
import MyCooldownsPage from '@/pages/user/MyCooldownsPage';
import PromotionsPage from '@/pages/promotions/PromotionsPage';
import PromotionDetailPage from '@/pages/promotions/PromotionDetailPage';
import DocsPage from '@/pages/DocsPage';
import OwnerProfilePage from '@/pages/OwnerProfilePage';
import FamilyGatePage, { type FamilyStatus } from '@/pages/FamilyGatePage';

// Layouts
import OwnerLayout from '@/layouts/OwnerLayout';
import AdminLayout from '@/layouts/AdminLayout';
import UserLayout from '@/layouts/UserLayout';

function App() {
  const { isAuthenticated, user, login, logout, accessToken } = useAuthStore();
  const [sessionReady, setSessionReady] = useState(false);
  const location = useLocation();

  // Discord-пользователь без ролей семьи видит окно заявки сразу после входа.
  const familyGateActive = !!user && user.user_type === 'discord' && user.role === 'user';
  const {
    data: familyStatus,
    isLoading: familyStatusLoading,
    isError: familyStatusError,
    refetch: refetchFamilyStatus,
  } = useQuery<FamilyStatus>({
    queryKey: ['family-status', user?.discord_id, user?.guild_id],
    queryFn: async () => (await authApi.familyStatus()).data,
    enabled: familyGateActive,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });

  // Тихо обновить сессию при загрузке: роль могла измениться (сверка выдала права).
  // refresh выдает токены уже с актуальной ролью из базы.
  useEffect(() => {
    if (!isAuthenticated) {
      setSessionReady(true);
      return;
    }
    const refresh = localStorage.getItem('refresh_token');
    if (!refresh) {
      setSessionReady(true);
      return;
    }
    (async () => {
      try {
        const { data } = await authApi.refreshToken(refresh);
        const me = await authApi.getCurrentUser();
        login(data.access_token, data.refresh_token, me.data);
      } catch {
        // refresh мертв — не оставляем «живой» вид с мертвым токеном (он
        // давал бы 403 на каждом запросе), сразу уводим на перелогин.
        forceLogout('expired');
      } finally {
        setSessionReady(true);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Фоновая «подзарядка» сессии: если долго сидишь на странице и ничего не
  // нажимаешь, токен всё равно обновится заранее. Если refresh уже мертв —
  // панель сама уйдет на логин, вместо пачки 403.
  useEffect(() => {
    if (!isAuthenticated || !accessToken || !sessionReady) return;
    const exp = accessTokenExpiry();
    const delay = exp ? Math.max(exp - Date.now() - REFRESH_AHEAD_MS, 15_000) : 15_000;
    const timer = window.setTimeout(() => {
      refreshAccessToken().catch(() => forceLogout('expired'));
    }, delay);
    return () => window.clearTimeout(timer);
  }, [isAuthenticated, accessToken, sessionReady]);

  // Отмечаем сессию активной: по этому heartbeat'у админка показывает,
  // кто сейчас в сети. Пинг раз в 45 сек + сразу при возврате на вкладку.
  useEffect(() => {
    if (!isAuthenticated || !sessionReady) return;
    const guildId = user?.guild_id;
    if (!guildId || user?.role === 'owner') return;
    const ping = () => { presenceApi.ping(guildId).catch(() => {}); };
    ping();
    const timer = window.setInterval(ping, 45_000);
    const onVisible = () => { if (document.visibilityState === 'visible') ping(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [isAuthenticated, sessionReady, user?.guild_id, user?.role]);

  // Не рендерим админку до подтверждения сессии: иначе компоненты успеют
  // послать запросы со старым guild_id из persist-стора → 403.
  if (isAuthenticated && !sessionReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-dark-900 text-gray-300">
        Загрузка сессии...
      </div>
    );
  }

  const gateExempt = ['/docs', '/login', '/auth/callback'].includes(location.pathname);
  if (familyGateActive && !gateExempt) {
    // Ошибка проверки НЕ должна открывать дашборд: иначе при любом сбое API
    // гейт молча пропускает всех, у кого нет роли семьи.
    if (familyStatusError) {
      return (
        <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-dark-900 text-gray-200 px-4 text-center">
          <p>Не удалось проверить роли в Discord. Попробуй ещё раз.</p>
          <div className="flex gap-3">
            <button onClick={() => refetchFamilyStatus()} className="btn btn-primary">Повторить</button>
            <button onClick={logout} className="btn btn-secondary">Выйти</button>
          </div>
        </div>
      );
    }
    if (familyStatusLoading || !familyStatus) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-dark-900 text-gray-300">
          Проверяю роли в Discord...
        </div>
      );
    }
    if (!familyStatus.in_family) return <FamilyGatePage status={familyStatus} />;
  }

  if (!isAuthenticated) {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/auth/callback" element={<DiscordCallbackPage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  // Stranger: только витрина серверов
  if (user?.role === 'stranger') {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/auth/callback" element={<DiscordCallbackPage />} />
        <Route path="/docs" element={<DocsPage />} />
        <Route path="*" element={<ShowcasePage />} />
      </Routes>
    );
  }

  // Owner routes
  if (user?.role === 'owner') {
    return (
      <ErrorBoundary title="Ошибка owner-панели">
      <OwnerLayout>
        <Routes>
          <Route path="/" element={<OwnerDashboard />} />
          <Route path="/profile" element={<OwnerProfilePage />} />
          <Route path="/docs" element={<DocsPage />} />
          <Route path="/owner/settings" element={<OwnerSettingsPage />} />
          <Route path="/owner/showcase" element={<ShowcaseManagePage />} />
          <Route path="/prices" element={<PricesPage />} />
          <Route path="/guilds/:guildId/roles" element={<RolesPage />} />
          <Route path="/guilds/:guildId/action-logs" element={<ActionLogsPage />} />
          <Route path="/guilds/:guildId/online" element={<OnlineUsersPage />} />
          <Route path="/guilds/:guildId/ranks" element={<RanksPage />} />
          <Route path="/guilds/:guildId/activations" element={<ActivationsPage />} />
          <Route path="/guilds/:guildId/promotions" element={<PromotionsPage />} />
          <Route path="/guilds/:guildId/promotions/:id" element={<PromotionDetailPage />} />
          <Route path="/guilds" element={<div>Guilds Management</div>} />
          <Route path="/guilds/:guildId" element={<div>Guild Details</div>} />
          <Route path="/applications" element={<ApplicationsPage />} />
          <Route path="/applications/new" element={<NewApplicationPage />} />
          <Route path="/applications/:id" element={<ApplicationDetailPage />} />
          <Route path="/guilds/:guildId/applications" element={<ApplicationsPage />} />
          <Route path="/guilds/:guildId/applications/new" element={<NewApplicationPage />} />
          <Route path="/guilds/:guildId/applications/:id" element={<ApplicationDetailPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </OwnerLayout>
      </ErrorBoundary>
    );
  }

  // Admin routes
  if (user?.role === 'admin') {
    return (
      <ErrorBoundary title="Ошибка админ-панели">
      <AdminLayout>
        <Routes>
          <Route path="/" element={<AdminDashboard />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/docs" element={<DocsPage />} />
          <Route path="/guilds/:guildId" element={<AdminDashboard />} />
          <Route path="/guilds/:guildId/roles" element={<RolesPage />} />
          <Route path="/roles" element={<RolesPage />} />
          <Route path="/action-logs" element={<ActionLogsPage />} />
          <Route path="/guilds/:guildId/action-logs" element={<ActionLogsPage />} />
          <Route path="/online" element={<OnlineUsersPage />} />
          <Route path="/guilds/:guildId/online" element={<OnlineUsersPage />} />
          <Route path="/contracts" element={<ContractsPage />} />
          <Route path="/contracts/new" element={<NewContractPage />} />
          <Route path="/contracts/:id" element={<ContractDetailPage />} />
          <Route path="/activations" element={<ActivationsPage />} />
          <Route path="/guilds/:guildId/activations" element={<ActivationsPage />} />
          <Route path="/applications" element={<ApplicationsPage />} />
          <Route path="/applications/new" element={<NewApplicationPage />} />
          <Route path="/applications/:id" element={<ApplicationDetailPage />} />
          <Route path="/reports" element={<BonusPage />} />
          <Route path="/ranks" element={<RanksPage />} />
          <Route path="/leaderboard" element={<LeaderboardPage />} />
          <Route path="/promotions" element={<PromotionsPage />} />
          <Route path="/promotions/:id" element={<PromotionDetailPage />} />
          <Route path="/guilds/:guildId/promotions" element={<PromotionsPage />} />
          <Route path="/guilds/:guildId/promotions/:id" element={<PromotionDetailPage />} />
          <Route path="/users" element={<UsersPage />} />
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route path="/panels" element={<PanelsPage />} />
          <Route path="/prices" element={<PricesPage />} />
          <Route path="/settings" element={<div>Settings</div>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AdminLayout>
      </ErrorBoundary>
    );
  }

  // Recruiter routes
  if (user?.role === 'recruiter') {
    return (
      <ErrorBoundary title="Ошибка панели">
      <UserLayout>
        <Routes>
          <Route path="/" element={<UserDashboard />} />
          <Route path="/contracts" element={<ContractsPage />} />
          <Route path="/contracts/new" element={<NewContractPage />} />
          <Route path="/contracts/:id" element={<ContractDetailPage />} />
          <Route path="/my-cooldowns" element={<MyCooldownsPage />} />
          <Route path="/applications" element={<ApplicationsPage />} />
          <Route path="/applications/new" element={<NewApplicationPage />} />
          <Route path="/applications/:id" element={<ApplicationDetailPage />} />
          <Route path="/prices" element={<PricesPage />} />
          <Route path="/reports" element={<BonusPage />} />
          <Route path="/ranks" element={<RanksPage />} />
          <Route path="/leaderboard" element={<LeaderboardPage />} />
          <Route path="/promotions" element={<PromotionsPage />} />
          <Route path="/promotions/:id" element={<PromotionDetailPage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/docs" element={<DocsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </UserLayout>
      </ErrorBoundary>
    );
  }

  // User routes
  return (
    <ErrorBoundary title="Ошибка панели">
    <UserLayout>
      <Routes>
        <Route path="/" element={<UserDashboard />} />
        <Route path="/contracts" element={<ContractsPage />} />
        <Route path="/contracts/new" element={<NewContractPage />} />
        <Route path="/contracts/:id" element={<ContractDetailPage />} />
        <Route path="/applications" element={<ApplicationsPage />} />
        <Route path="/applications/new" element={<NewApplicationPage />} />
        <Route path="/applications/:id" element={<ApplicationDetailPage />} />
        <Route path="/prices" element={<PricesPage />} />
        <Route path="/my-cooldowns" element={<MyCooldownsPage />} />
        <Route path="/reports" element={<BonusPage />} />
        <Route path="/ranks" element={<RanksPage />} />
        <Route path="/leaderboard" element={<LeaderboardPage />} />
        <Route path="/promotions" element={<PromotionsPage />} />
        <Route path="/promotions/:id" element={<PromotionDetailPage />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/docs" element={<DocsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </UserLayout>
    </ErrorBoundary>
  );
}

export default App;
