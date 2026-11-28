import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { asArray, bonusApi, guildsApi } from '@/lib/api';
import { useAuthStore } from '@/store/authStore';
import {
  Users, Wifi, Shield, FileText, CheckCircle, Clock, XCircle, Plus,
  AlertTriangle, Banknote, CalendarDays,
} from 'lucide-react';

const HOUR = 3600000;
const DAY = 24 * HOUR;

function ruDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso || '—';
}

function formatLeft(ms: number): string {
  if (ms <= 0) return 'неделя закрыта';
  const days = Math.floor(ms / DAY);
  const hours = Math.floor((ms % DAY) / HOUR);
  const mins = Math.floor((ms % HOUR) / 60000);
  const secs = Math.floor((ms % 60000) / 1000);
  const pad = (v: number) => String(v).padStart(2, '0');
  return days > 0 ? `${days} д ${pad(hours)} ч ${pad(mins)} мин` : `${pad(hours)}:${pad(mins)}:${pad(secs)}`;
}

function useNow(): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  return now;
}

function WeekReminder({ week }: { week: any }) {
  const now = useNow();
  const deadline = Number(week?.deadline_ms || 0);
  const left = deadline ? deadline - now : 0;
  const urgency = !deadline || left <= 0 ? 'closed' : left < 7 * HOUR ? 'red' : left < DAY ? 'orange' : 'green';

  const tone = {
    green: 'border-green-300 bg-green-50 dark:bg-green-900/20 dark:border-green-800 text-green-800 dark:text-green-200',
    orange: 'border-orange-400 bg-orange-50 dark:bg-orange-900/20 dark:border-orange-800 text-orange-800 dark:text-orange-200',
    red: 'border-red-400 bg-red-50 dark:bg-red-900/20 dark:border-red-800 text-red-800 dark:text-red-200',
    closed: 'border-gray-300 bg-gray-50 dark:bg-dark-800 text-gray-600 dark:text-gray-300',
  }[urgency];

  return (
    <div className={`p-5 rounded-xl border-2 ${tone}`}>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="font-bold text-lg flex items-center gap-2">
            {urgency === 'red' ? <AlertTriangle size={22} /> : urgency === 'orange' ? <Clock size={22} /> : <Banknote size={22} />}
            {left <= 0 ? 'Приём премий за эту неделю закрыт' : 'Напоминание: подай премию до конца недели'}
          </p>
          <p className="text-sm mt-1">
            Неделя {ruDate(week?.week_start)} — {ruDate(week?.week_end)} · дедлайн понедельник 07:00 МСК
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs uppercase tracking-wide opacity-70">Осталось</p>
          <p className={`text-3xl font-bold tabular-nums ${urgency === 'red' ? 'animate-pulse' : ''}`}>
            {formatLeft(left)}
          </p>
        </div>
      </div>
      {left > 0 && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm">
            {urgency === 'red'
              ? 'Осталось меньше 7 часов — успей отправить и принять премию.'
              : urgency === 'orange'
                ? 'Меньше суток — пора проверить контракты и подать отчёт.'
                : 'Подай премию за контракты этой недели заранее.'}
          </p>
          <Link to="/reports" className="btn btn-primary text-sm flex items-center gap-2">
            <CalendarDays size={16} /> Открыть премии
          </Link>
        </div>
      )}
    </div>
  );
}

function WeekStatusCard({ week, report }: { week: any; report: any | null }) {
  const status = String(report?.status || '');
  const now = useNow();

  if (!status) return <WeekReminder week={week} />;

  const tone = {
    pending: 'border-yellow-400 bg-yellow-50 dark:bg-yellow-900/20 dark:border-yellow-800 text-yellow-900 dark:text-yellow-100',
    approved: 'border-green-400 bg-green-50 dark:bg-green-900/20 dark:border-green-800 text-green-900 dark:text-green-100',
    rejected: 'border-red-400 bg-red-50 dark:bg-red-900/20 dark:border-red-800 text-red-900 dark:text-red-100',
  }[status] || 'border-gray-300 bg-gray-50 dark:bg-dark-800 text-gray-700 dark:text-gray-200';

  const titles: Record<string, string> = {
    pending: 'Премия подана — ожидает рассмотрения',
    approved: 'Премия принята',
    rejected: 'Премия отклонена — можно подать заново',
  };
  const icons: Record<string, any> = {
    pending: Clock,
    approved: CheckCircle,
    rejected: XCircle,
  };
  const Icon = icons[status] || Banknote;
  const left = Number(week?.deadline_ms || 0) ? Number(week.deadline_ms) - now : 0;

  return (
    <div className={`p-5 rounded-xl border-2 ${tone}`}>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="font-bold text-lg flex items-center gap-2">
            <Icon size={22} className={status === 'rejected' && left > 0 ? 'animate-pulse' : ''} />
            {titles[status] || 'Премия подана'}
          </p>
          <p className="text-sm mt-1">
            Неделя {ruDate(week?.week_start)} — {ruDate(week?.week_end)}
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs uppercase tracking-wide opacity-70">Сумма премии</p>
          <p className="text-3xl font-bold tabular-nums">
            {new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(Number(report.amount || 0))}
          </p>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        {status === 'pending' ? (
          <p className="text-sm">Осталось до конца недели: <span className="font-semibold tabular-nums">{formatLeft(left)}</span></p>
        ) : status === 'rejected' ? (
          <p className="text-sm">
            {report.admin_notes ? `Причина: ${report.admin_notes}. ` : ''}
            Повторная подача разрешена.
          </p>
        ) : (
          <p className="text-sm">Премия по этой неделе засчитана.</p>
        )}
        <Link to="/reports" className="btn btn-primary text-sm flex items-center gap-2">
          <CalendarDays size={16} />
          {status === 'rejected' ? 'Подать заново' : 'Открыть премии'}
        </Link>
      </div>
    </div>
  );
}

export default function UserDashboard() {
  const { user } = useAuthStore();
  const guildId = user?.guild_id || '';

  const { data, isLoading } = useQuery({
    queryKey: ['dashboard', guildId],
    queryFn: async () => (await guildsApi.dashboard(guildId)).data,
    enabled: !!guildId,
  });

  const { data: myReports } = useQuery({
    queryKey: ['my-bonus-reports', guildId],
    queryFn: async () => (await bonusApi.list(guildId)).data,
    enabled: !!guildId,
    staleTime: 30_000,
  });

  const week = data?.bonus_week;
  const reports = asArray(myReports);
  const weekReports = reports.filter((r: any) =>
    String(r.week_end || '') === String(week?.week_end || '')
  );
  // Актуальная заявка за неделю: принятая/ожидающая важнее отклонённой,
  // а из нескольких берём самую свежую. Отклонённая не блокирует повтор.
  const priority: Record<string, number> = { pending: 0, approved: 0, rejected: 1 };
  const weekReport = weekReports.slice().sort((a: any, b: any) => {
    const d = (priority[String(a.status)] ?? 2) - (priority[String(b.status)] ?? 2);
    return d || String(b.created_at || '').localeCompare(String(a.created_at || ''));
  })[0] || null;

  const my = data?.my_contracts || { total: 0, approved: 0, pending: 0, rejected: 0 };
  const recent: any[] = data?.my_recent || [];

  const stat = (label: string, value: any, icon: any, color: string) => (
    <div className="card">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm text-gray-600 dark:text-gray-400">{label}</p>
          <p className="text-3xl font-bold mt-1">{value ?? '—'}</p>
        </div>
        <div className={`w-12 h-12 rounded-lg flex items-center justify-center ${color}`}>
          {icon}
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold mb-2">{data?.guild_name || 'Мой дашборд'}</h1>
          <p className="text-gray-600 dark:text-gray-400">
            Моя статистика{data?.my_rank ? ` • Ранг: ${data.my_rank}` : ''}
          </p>
        </div>
        <Link to="/contracts/new" className="btn btn-primary flex items-center gap-2">
          <Plus size={18} /> Отправить контракт
        </Link>
      </div>

      {isLoading ? (
        <p className="text-gray-500">Загрузка...</p>
      ) : (
        <>
          <WeekStatusCard week={week} report={weekReport} />

          <div>
            <h2 className="text-lg font-bold mb-3">Сервер</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
              {stat('Всего участников', data?.members_total,
                <Users size={24} className="text-blue-600 dark:text-blue-400" />,
                'bg-blue-100 dark:bg-blue-900/30')}
              {stat('Онлайн', data?.members_online,
                <Wifi size={24} className="text-green-600 dark:text-green-400" />,
                'bg-green-100 dark:bg-green-900/30')}
              {stat('Админов', data?.admins,
                <Shield size={24} className="text-purple-600 dark:text-purple-400" />,
                'bg-purple-100 dark:bg-purple-900/30')}
              {stat('Рекрутов', data?.recruiters,
                <Shield size={24} className="text-orange-600 dark:text-orange-400" />,
                'bg-orange-100 dark:bg-orange-900/30')}
            </div>
          </div>

          <div>
            <h2 className="text-lg font-bold mb-3">Мои контракты</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
              {stat('Всего', my.total,
                <FileText size={24} className="text-blue-600 dark:text-blue-400" />,
                'bg-blue-100 dark:bg-blue-900/30')}
              {stat('Выполнено', my.approved,
                <CheckCircle size={24} className="text-green-600 dark:text-green-400" />,
                'bg-green-100 dark:bg-green-900/30')}
              {stat('Ожидают', my.pending,
                <Clock size={24} className="text-yellow-600 dark:text-yellow-400" />,
                'bg-yellow-100 dark:bg-yellow-900/30')}
              {stat('Отклонено', my.rejected,
                <XCircle size={24} className="text-red-600 dark:text-red-400" />,
                'bg-red-100 dark:bg-red-900/30')}
            </div>
          </div>

          <div className="card">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-xl font-bold">Последние контракты</h2>
              <Link to="/contracts" className="text-sm text-primary-600 dark:text-primary-400 hover:underline">
                Все →
              </Link>
            </div>
            {recent.length === 0 ? (
              <p className="text-gray-500 text-sm">Пока пусто.</p>
            ) : (
              <div className="space-y-2">
                {recent.map((ct: any) => (
                  <Link key={ct.id} to={`/contracts/${ct.id}`} className="block">
                    <div className="flex items-center justify-between p-3 bg-gray-50 dark:bg-dark-700 rounded-lg hover:bg-gray-100 dark:hover:bg-dark-600">
                      <p className="font-medium">#{ct.id} • {ct.contract_type}{ct.price ? ` • ${ct.price}` : ''}</p>
                      <span className="text-xs text-gray-500">{ct.status} • {ct.created_at}</span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
