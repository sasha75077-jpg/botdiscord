import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useMutation } from '@tanstack/react-query';
import { usersApi, guildsApi } from '@/lib/api';
import { useAuthStore } from '@/store/authStore';
import {
  User as UserIcon, CheckCircle, AlertTriangle, TrendingUp, FileText,
  Award, ClipboardList, Banknote,
} from 'lucide-react';

type Tab = 'overview' | 'contracts' | 'bonus';

const TABS: Array<{ id: Tab; name: string }> = [
  { id: 'overview', name: 'Обзор' },
  { id: 'contracts', name: 'Выполненные контракты' },
  { id: 'bonus', name: 'Сумма премий' },
];

function Bar({ done, need }: { done: number; need: number | null }) {
  if (need === null || need <= 0) return null;
  const pct = Math.min(100, Math.round((done / need) * 100));
  return (
    <div className="mt-1">
      <div className="h-2 bg-gray-200 dark:bg-dark-700 rounded-full overflow-hidden">
        <div className="h-full bg-primary-600 rounded-full" style={{ width: `${pct}%` }} />
      </div>
      <p className="text-xs text-gray-500 mt-1">{done} / {need} ({pct}%)</p>
    </div>
  );
}

const money = (v: number) =>
  new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(Number(v) || 0);

const ROLE_LABELS: Record<string, string> = {
  owner: 'Владелец',
  admin: 'Администратор',
  recruiter: 'Рекрутер',
  user: 'Пользователь',
  stranger: 'Гость',
};

export default function ProfilePage() {
  const { user } = useAuthStore();
  const guildId = user?.guild_id || '';
  const [tab, setTab] = useState<Tab>('overview');
  const [myStatic, setMyStatic] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const { data } = useQuery({
    queryKey: ['dashboard', guildId],
    queryFn: async () => (await guildsApi.dashboard(guildId)).data,
    enabled: !!guildId,
  });

  const saveStatic = useMutation({
    mutationFn: () => usersApi.setMyStatic(guildId, myStatic),
    onSuccess: () => setMsg({ ok: true, text: 'Static сохранен' }),
    onError: (e: any) => setMsg({ ok: false, text: e.response?.data?.error || 'Ошибка' }),
  });

  const my = data?.my_contracts || { total: 0, approved: 0, pending: 0, rejected: 0 };
  const progress = data?.progress;
  const completedAllTime = data?.my_contracts_completed_all_time ?? my.approved ?? 0;
  const byType: Array<{ contract_type: string; c: number }> = data?.my_contracts_by_type_all_time || [];
  const accepted: Array<{ id: number; contract_type: string; price?: number; created_at: string }> =
    data?.my_accepted_contracts_all_time || [];
  const bonusAllTime = data?.my_bonus_total_all_time ?? 0;
  const bonusReports = data?.my_bonus_reports_all_time ?? 0;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <h1 className="text-3xl font-bold flex items-center gap-2">
          <UserIcon size={28} /> Мой профиль
        </h1>
        <Link to="/docs" className="btn btn-secondary inline-flex items-center gap-2">
          Документация <FileText size={16} />
        </Link>
      </div>

      {msg && (
        <div
          className={`p-3 rounded-lg border flex items-center gap-2 ${
            msg.ok
              ? 'bg-green-50 border-green-300 text-green-800 dark:bg-green-900/20 dark:border-green-800 dark:text-green-200'
              : 'bg-red-50 border-red-300 text-red-800 dark:bg-red-900/20 dark:border-red-800 dark:text-red-200'
          }`}
        >
          {msg.ok ? <CheckCircle size={18} /> : <AlertTriangle size={18} />}
          {msg.text}
        </div>
      )}

      <div className="flex gap-2 flex-wrap">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`px-4 py-2 rounded-lg text-sm font-medium ${
              tab === t.id
                ? 'bg-primary-600 text-white'
                : 'bg-gray-100 dark:bg-dark-700 text-gray-700 dark:text-gray-300'
            }`}
          >
            {t.name}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="card bg-gradient-to-br from-primary-50 to-primary-100 dark:from-primary-900/20 dark:to-primary-800/20 border-primary-200 dark:border-primary-800">
              <p className="text-sm text-gray-600 dark:text-gray-400">Discord ID</p>
              <p className="font-mono font-semibold truncate">{user?.discord_id || user?.email}</p>
              <p className="text-sm text-gray-600 dark:text-gray-400 mt-3">Роль на сайте</p>
              <p className="font-semibold">
                {user?.role ? ROLE_LABELS[user.role] || user.role : '—'}
              </p>
              <p className="text-sm text-gray-600 dark:text-gray-400 mt-3">Ранг в семье</p>
              <p className="text-2xl font-bold text-primary-700 dark:text-primary-300">{data?.my_rank || '—'}</p>
            </div>

            <div className="card">
              <p className="font-semibold flex items-center gap-2 mb-2">
                <FileText size={18} /> Мои контракты
              </p>
              <p className="text-3xl font-bold">{my.total}</p>
              <p className="text-sm text-gray-500 mt-1">
                ✅ {my.approved} • ⏳ {my.pending} • ❌ {my.rejected}
              </p>
            </div>

            <div className="card">
              <p className="font-semibold flex items-center gap-2 mb-2">
                <Award size={18} /> Static для премии
              </p>
              <p className="text-sm text-gray-500 mb-2">Попадет в выгрузку выплат.</p>
              <div className="flex gap-2">
                <input
                  value={myStatic}
                  onChange={(e) => setMyStatic(e.target.value)}
                  placeholder="Например: 4132"
                  className="input flex-1"
                />
                <button onClick={() => saveStatic.mutate()} disabled={saveStatic.isPending} className="btn btn-primary text-sm">
                  ОК
                </button>
              </div>
            </div>
          </div>

          <div className="card">
            <h2 className="text-xl font-bold mb-1 flex items-center gap-2">
              <TrendingUp size={22} /> Путь к следующему рангу
            </h2>
            {!progress ? (
              <p className="text-gray-500 text-sm mt-2">
                {data?.my_rank ? 'Ты на максимальном ранге 🎉' : 'Ранг не определен — нужна роль ранга в Discord.'}
              </p>
            ) : (
              <div className="mt-2">
                <p className="font-semibold">
                  {data?.my_rank} → {progress.next_rank}
                </p>
                {progress.admin_only ? (
                  <p className="text-sm text-blue-700 dark:text-blue-300 mt-2">
                    Следующий ранг «{progress.next_rank}» назначается только администратором — роль выдаётся в Discord.
                  </p>
                ) : (
                <div className="mt-3 space-y-3">
                  <div>
                    <p className="text-sm font-medium text-green-700 dark:text-green-300">
                      Основная система — только семейные (дары моря, сдача, товары, ателье)
                    </p>
                    <Bar done={progress.family_done} need={progress.family_need} />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-blue-700 dark:text-blue-300">
                      Альтернативная система — семейные поменьше + личные (тюнинг, курьер еды)
                    </p>
                    <p className="text-xs text-gray-500 mt-1">Семейные</p>
                    <Bar done={progress.family_done} need={progress.alt_family_need} />
                    <p className="text-xs text-gray-500 mt-1">Личные</p>
                    <Bar done={progress.personal_done} need={progress.personal_need} />
                  </div>
                </div>
                )}
                <p className="text-xs text-gray-500 mt-3">
                  Активация, агитации и добыча в повышение не засчитываются.
                </p>
              </div>
            )}
          </div>
        </>
      )}

      {tab === 'contracts' && (
        <div className="space-y-6">
          <div className="card bg-gradient-to-br from-green-50 to-white dark:from-green-900/20 dark:to-dark-800 border-green-200 dark:border-green-800">
            <p className="font-semibold flex items-center gap-2 text-gray-700 dark:text-gray-200">
              <ClipboardList size={18} /> Всего принятых контрактов
            </p>
            <p className="text-5xl font-bold text-green-700 dark:text-green-300 mt-3">{money(completedAllTime)}</p>
            <p className="text-sm text-gray-500 mt-2">За всё время. Ожидающие и отклонённые не учитываются.</p>
          </div>

          <div className="card">
            <h2 className="text-xl font-bold mb-3">Разбивка по типам</h2>
            {byType.length === 0 ? (
              <p className="text-gray-500 text-sm">Принятых контрактов пока нет.</p>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                {byType.map((row) => {
                  const pct = completedAllTime > 0
                    ? Math.round((row.c / completedAllTime) * 100) : 0;
                  return (
                    <div key={row.contract_type} className="p-4 rounded-lg bg-gray-50 dark:bg-dark-700">
                      <p className="text-sm text-gray-600 dark:text-gray-400 truncate" title={row.contract_type}>
                        {row.contract_type || '—'}
                      </p>
                      <p className="text-2xl font-bold mt-1">{money(row.c)}</p>
                      <div className="h-2 bg-gray-200 dark:bg-dark-600 rounded-full overflow-hidden mt-2">
                        <div className="h-full bg-green-500 rounded-full" style={{ width: `${pct}%` }} />
                      </div>
                      <p className="text-xs text-gray-500 mt-1">{pct}% от всех принятых</p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="card">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-xl font-bold">Все принятые контракты</h2>
              <Link to="/contracts" className="text-sm text-primary-600 dark:text-primary-400 hover:underline">
                Все контракты →
              </Link>
            </div>
            {accepted.length === 0 ? (
              <p className="text-gray-500 text-sm">Пока пусто.</p>
            ) : (
              <div className="space-y-2">
                {accepted.map((ct) => (
                  <Link key={ct.id} to={`/contracts/${ct.id}`} className="block">
                    <div className="flex items-center justify-between gap-3 p-3 bg-gray-50 dark:bg-dark-700 rounded-lg hover:bg-gray-100 dark:hover:bg-dark-600">
                      <p className="font-medium truncate">
                        #{ct.id} • {ct.contract_type}{ct.price ? ` • ${money(ct.price)}` : ''}
                      </p>
                      <span className="text-xs text-gray-500 flex-shrink-0">
                        {(ct.created_at || '').slice(0, 10)}
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
            {accepted.length >= 300 && (
              <p className="text-xs text-gray-500 mt-3">Показаны последние 300 контрактов.</p>
            )}
          </div>
        </div>
      )}

      {tab === 'bonus' && (
        <div className="card bg-gradient-to-br from-amber-50 to-white dark:from-amber-900/20 dark:to-dark-800 border-amber-200 dark:border-amber-800">
          <p className="font-semibold flex items-center gap-2 text-gray-700 dark:text-gray-200">
            <Banknote size={18} /> Сумма премий за всё время
          </p>
          <p className="text-5xl font-bold text-amber-700 dark:text-amber-300 mt-3">{money(bonusAllTime)}</p>
          <p className="text-sm text-gray-500 mt-2">
            Принятые премии: {money(bonusReports)} выплат. Сумма по всем неделям, без ограничения периодом.
          </p>
        </div>
      )}
    </div>
  );
}
