import { ReactNode, useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { usePendingCounts } from '@/hooks/usePendingCounts';
import GuildSwitcher from '@/components/GuildSwitcher';
import SidebarBadge from '@/components/SidebarBadge';
import ThemeToggle from '@/components/ThemeToggle';
import WinterToggle from '@/components/WinterToggle';
import WinterGarland from '@/components/WinterGarland';
import {
  LayoutDashboard,
  FileText,
  Users,
  Settings,
  LogOut,
  Menu,
  X,
  ClipboardList,
  Shield,
  Bell,
  Banknote,
  TrendingUp,
  Trophy,
  ScrollText,
  Radio,
  Activity,
  BookOpen,
  User,
  ChevronDown,
  Inbox,
} from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface NavItem {
  name: string;
  href: string;
  icon: typeof LayoutDashboard;
  count?: number;
}

export default function AdminLayout({ children }: Props) {
  const location = useLocation();
  const { user, logout } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const showAvatar = !!user?.avatar && !avatarFailed;
  const adminName = user?.global_name || user?.username || 'Администратор';
  const counts = usePendingCounts(user?.guild_id);

  const isItemActive = (href: string) =>
    location.pathname === href || location.pathname.startsWith(`${href}/`);

  const pendingItems: NavItem[] = [
    { name: 'Контракты', href: '/contracts', icon: FileText, count: counts.contracts },
    { name: 'Премии', href: '/reports', icon: ClipboardList, count: counts.bonus },
    { name: 'Заявки в семью', href: '/applications', icon: ClipboardList, count: counts.applications },
    { name: 'Повышения', href: '/promotions', icon: TrendingUp, count: counts.promotions },
  ];

  const mainItems: NavItem[] = [
    { name: 'Активации', href: '/activations', icon: Activity },
    { name: 'Пользователи', href: '/users', icon: Users },
    { name: 'В сети', href: '/online', icon: Radio },
    { name: 'Таблица', href: '/leaderboard', icon: Trophy },
    { name: 'Документация', href: '/docs', icon: BookOpen },
  ];

  const settingsItems: NavItem[] = [
    { name: 'Уведомления', href: '/notifications', icon: Bell },
    { name: 'Панели', href: '/panels', icon: LayoutDashboard },
    { name: 'Ранги', href: '/ranks', icon: TrendingUp },
    { name: 'Выплаты', href: '/prices', icon: Banknote },
    { name: 'Роли', href: '/roles', icon: Shield },
    { name: 'Журнал действий', href: '/action-logs', icon: ScrollText },
  ];

  const pendingActive = pendingItems.some((item) => isItemActive(item.href));
  const settingsActive = settingsItems.some((item) => isItemActive(item.href));
  const [pendingOpen, setPendingOpen] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    if (pendingActive) setPendingOpen(true);
  }, [pendingActive]);

  useEffect(() => {
    if (settingsActive) setSettingsOpen(true);
  }, [settingsActive]);

  const renderLink = (item: NavItem, nested = false) => {
    const Icon = item.icon;
    const isActive = isItemActive(item.href);

    return (
      <Link
        key={item.name}
        to={item.href}
        onClick={() => setSidebarOpen(false)}
        aria-current={isActive ? 'page' : undefined}
        className={`nav-switch flex items-center gap-3 rounded-lg transition-all duration-200 ${
          nested ? 'pl-3 pr-2 py-2' : 'px-4 py-3'
        } ${
          isActive
            ? 'bg-primary-50 dark:bg-primary-900/20 text-primary-600 dark:text-primary-400 nav-switch-active'
            : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-dark-700'
        }`}
      >
        <Icon size={nested ? 18 : 20} />
        <span className={nested ? 'text-sm' : 'font-medium'}>{item.name}</span>
        <SidebarBadge count={item.count || 0} active={isActive} />
      </Link>
    );
  };

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-dark-900">
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 w-64 bg-white dark:bg-dark-800 border-r border-gray-200 dark:border-dark-700 z-50 transform transition-transform duration-300 lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex flex-col h-full">
          <div className="flex items-center justify-between p-6 border-b border-gray-200 dark:border-dark-700">
            <h1 className="text-2xl font-bold text-primary-600">MajesticBotFam</h1>
            <button
              onClick={() => setSidebarOpen(false)}
              className="lg:hidden text-gray-500 hover:text-gray-700"
            >
              <X size={24} />
            </button>
          </div>

          <div className="p-4 border-b border-gray-200 dark:border-dark-700">
            <div className="flex items-center gap-3">
              {showAvatar ? (
                <img
                  src={user!.avatar!}
                  alt=""
                  className="w-10 h-10 rounded-full object-cover flex-shrink-0"
                  onError={() => setAvatarFailed(true)}
                />
              ) : (
                <div className="w-10 h-10 rounded-full bg-primary-600 flex items-center justify-center text-white font-bold">
                  {adminName[0].toUpperCase()}
                </div>
              )}
              <div className="flex-1 min-w-0">
                <p className="font-medium truncate">{adminName}</p>
                <p className="text-xs text-gray-500 dark:text-gray-400">Администратор</p>
              </div>
            </div>
          </div>

          <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
            {renderLink({ name: 'Дашборд', href: '/', icon: LayoutDashboard })}

            <div>
              <button
                type="button"
                onClick={() => setPendingOpen((open) => !open)}
                aria-expanded={pendingOpen}
                className={`w-full flex items-center gap-3 px-4 py-3 rounded-lg transition-colors ${
                  pendingActive
                    ? 'text-primary-600 dark:text-primary-400'
                    : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-dark-700'
                }`}
              >
                <Inbox size={20} />
                <span className="font-medium">Ожидают</span>
                <SidebarBadge count={counts.total} />
                <ChevronDown
                  size={16}
                  className={`transition-transform duration-200 ${pendingOpen ? 'rotate-180' : ''}`}
                />
              </button>
              {pendingOpen && (
                <div className="mt-1 ml-4 pl-2 space-y-1 border-l border-gray-200 dark:border-dark-700">
                  {pendingItems.map((item) => renderLink(item, true))}
                </div>
              )}
            </div>

            {renderLink({ name: 'Профиль', href: '/profile', icon: User })}
            {mainItems.map((item) => renderLink(item))}

            <div>
              <button
                type="button"
                onClick={() => setSettingsOpen((open) => !open)}
                aria-expanded={settingsOpen}
                className={`w-full flex items-center gap-3 px-4 py-3 rounded-lg transition-colors ${
                  settingsActive
                    ? 'text-primary-600 dark:text-primary-400'
                    : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-dark-700'
                }`}
              >
                <Settings size={20} />
                <span className="font-medium">Настройки</span>
                <ChevronDown
                  size={16}
                  className={`ml-auto transition-transform duration-200 ${settingsOpen ? 'rotate-180' : ''}`}
                />
              </button>
              {settingsOpen && (
                <div className="mt-1 ml-4 pl-2 space-y-1 border-l border-gray-200 dark:border-dark-700">
                  {settingsItems.map((item) => renderLink(item, true))}
                </div>
              )}
            </div>
          </nav>

          <div className="p-4 border-t border-gray-200 dark:border-dark-700">
            <button
              onClick={logout}
              className="flex items-center gap-3 px-4 py-3 w-full rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
            >
              <LogOut size={20} />
              <span className="font-medium">Выйти</span>
            </button>
          </div>
        </div>
      </aside>

      <div className="lg:pl-64">
        <header className="bg-white dark:bg-dark-800 border-b border-gray-200 dark:border-dark-700 sticky top-0 z-30">
          <WinterGarland />
          <div className="flex items-center justify-between px-6 py-4">
            <button
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden text-gray-500 hover:text-gray-700"
            >
              <Menu size={24} />
            </button>
            <div className="flex-1 lg:flex-none">
              <h2 className="text-xl font-bold">Admin Panel</h2>
            </div>
            <GuildSwitcher />
            <WinterToggle />
            <ThemeToggle />
          </div>
        </header>

        <main className="p-6">{children}</main>
      </div>
    </div>
  );
}
