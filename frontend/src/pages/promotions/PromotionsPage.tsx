import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { promotionsApi, asArray } from '@/lib/api';
import { useAuthStore } from '@/store/authStore';
import { useGuildParamSync } from '@/hooks/useGuildParamSync';
import {
  TrendingUp, ArrowRight, ClipboardList, FileText,
  CheckCircle, XCircle, AlertTriangle, Hand,
} from 'lucide-react';

const TABS = [
  { id: undefined, name: 'Все' },
  { id: 'pending', name: 'Ожидают' },
  { id: 'approved', name: 'Принятые' },
  { id: 'rejected', name: 'Отклоненные' },
];

function statusLabel(s: string) {
  return s === 'approved' ? 'Принят' : s === 'rejected' ? 'Отклонён' : 'Ожидает';
}

function statusClass(s: string) {
  return s === 'approved'
    ? 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300'
    : s === 'rejected'
      ? 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300'
      : 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-300';
}

export default function PromotionsPage() {
  const { user } = useAuthStore();
  const queryClient = useQueryClient();
  useGuildParamSync();
  const { guildId: paramGuildId } = useParams<{ guildId: string }>();
  const guildId = paramGuildId ?? user?.guild_id ?? '';
  const isStaff = user?.role === 'owner' || user?.role === 'admin' || user?.role === 'recruiter';
  const ranksHref = user?.role === 'owner' && guildId
    ? `/guilds/${guildId}/ranks`
    : '/ranks';
  const [tab, setTab] = useState<string | undefined>(undefined);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [creditUser, setCreditUser] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['promotions', guildId, tab],
    queryFn: async () => (await promotionsApi.list(guildId, { status: tab })).data,
    enabled: !!guildId,
    refetchInterval: 10000,
  });
  const { data: creditsData } = useQuery({
    queryKey: ['promotion-credits', guildId, creditUser],
    queryFn: async () =>
      (await promotionsApi.credits(guildId, isStaff && creditUser ? { discord_id: creditUser } : undefined)).data,
    enabled: !!guildId,
  });

  const submit = useMutation({
    mutationFn: (system: 'main' | 'alt') => promotionsApi.submit(guildId, system),
    onSuccess: () => {
      setMsg({ ok: true, text: 'Отчёт подан — бот опубликует его в канале повышений.' });
      queryClient.invalidateQueries({ queryKey: ['promotions', guildId] });
    },
    onError: (e: any) => setMsg({ ok: false, text: e.response?.data?.error || 'Ошибка подачи' }),
  });

  const reports: any[] = asArray(data?.reports);
  const p = data?.progress;
  const credits: any[] = asArray(creditsData?.credits);
  const active = reports.some((r) => r.status === 'pending');

  const submitButtons = (kind: 'main' | 'alt') => {
    if (!p || !p.next_rank_id) return false;
    if (kind === 'main') return Number(p.family_have || 0) >= Number(p.family_need ?? Infinity);
    return Number(p.family_have || 0) >= Number(p.alt_family_need ?? Infinity)
      && Number(p.personal_have || 0) >= Number(p.personal_need ?? Infinity)
      && (!p.surname_required || !!p.surname_changed);
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h1 className="text-3xl font-bold flex items-center gap-2">
          <TrendingUp size={28} /> Повышения
        </h1>
        <Link to={ranksHref} className="btn btn-secondary flex items-center gap-2">
          Лестница рангов <ArrowRight size={16} />
        </Link>
      </div>

      {msg && (
        <div className={`p-3 rounded-lg border flex items-center gap-2 ${
          msg.ok
            ? 'bg-green-50 border-green-300 text-green-800 dark:bg-green-900/20 dark:border-green-800 dark:text-green-200'
            : 'bg-red-50 border-red-300 text-red-800 dark:bg-red-900/20 dark:border-red-800 dark:text-red-200'
        }`}>
          {msg.ok ? <CheckCircle size={18} /> : <AlertTriangle size={18} />}
          {msg.text}
        </div>
      )}

      {!isStaff && p && (
        <div className="card">
          <h2 className="text-xl font-bold mb-1">Твой прогресс</h2>
          <p className="text-sm text-gray-500 mb-4">
            {p.rank ? `${p.rank} → ${p.next_rank || 'максимальный ранг'}` : 'Ранг не определён'}
          </p>
          <div className="grid gap-3 md:grid-cols-3 mb-4">
            <div className="p-3 bg-gray-50 dark:bg-dark-700 rounded-lg">
              <p className="text-xs text-gray-500">Семейные (основная)</p>
              <p className="font-semibold">{p.family_have} / {p.family_need ?? '—'}</p>
            </div>
            <div className="p-3 bg-gray-50 dark:bg-dark-700 rounded-lg">
              <p className="text-xs text-gray-500">Семейные (альт)</p>
              <p className="font-semibold">{p.family_have} / {p.alt_family_need ?? '—'}</p>
            </div>
            <div className="p-3 bg-gray-50 dark:bg-dark-700 rounded-lg">
              <p className="text-xs text-gray-500">Личные (тюнинг, курьер)</p>
              <p className="font-semibold">{p.personal_have} / {p.personal_need ?? '—'}</p>
            </div>
          </div>
          {p.surname_required && (
            <p className="text-sm mb-3">
              Смена фамилии: {p.surname_changed ? 'выполнена' : 'требуется'}
            </p>
          )}
          <div className="flex gap-2 flex-wrap">
            <button
              className="btn btn-primary flex items-center gap-2 disabled:opacity-40"
              disabled={submit.isPending || active || !submitButtons('main') || !p.next_rank_id}
              onClick={() => submit.mutate('main')}
            >
              <CheckCircle size={16} /> Подать (основная)
            </button>
            <button
              className="btn btn-primary flex items-center gap-2 disabled:opacity-40"
              disabled={submit.isPending || active || !submitButtons('alt') || !p.next_rank_id}
              onClick={() => submit.mutate('alt')}
            >
              <CheckCircle size={16} /> Подать (альтернативная)
            </button>
          </div>
          {active && <p className="text-sm text-yellow-600 dark:text-yellow-400 mt-3">У тебя уже есть отчёт на рассмотрении.</p>}
          {!p.next_rank_id && <p className="text-sm text-gray-500 mt-3">Лестница рангов не настроена.</p>}
        </div>
      )}

      <div className="card">
        <h2 className="text-xl font-bold mb-3 flex items-center gap-2">
          <ClipboardList size={20} /> Отчёты на повышение
        </h2>
        {isStaff && (
          <div className="flex gap-2 flex-wrap mb-4">
            {TABS.map((t) => (
              <button
                key={t.name}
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
        )}
        {isLoading ? (
          <p className="text-gray-500">Загрузка...</p>
        ) : reports.length === 0 ? (
          <p className="text-gray-500">Отчётов нет.</p>
        ) : (
          <div className="space-y-2">
            {reports.map((r) => (
              <Link
                key={r.id}
                to={`/promotions/${r.id}`}
                className="block p-3 bg-gray-50 dark:bg-dark-700 rounded-lg hover:shadow transition-shadow"
              >
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold truncate">
                      #{r.id} · {r.from_rank_name || '?'} → {r.to_rank_name || '?'}
                    </p>
                    <p className="text-sm text-gray-500 truncate">
                      {r.system_type === 'alt' ? 'Альтернативная' : 'Основная'}
                      {' · '}{r.applicant?.username || r.discord_id}
                      {r.taker && ` · взял: ${r.taker.username || r.taker.id}`}
                      {' · '}{r.created_at}
                    </p>
                  </div>
                  <span className={`px-3 py-1 rounded-full text-xs font-medium ${statusClass(r.status)}`}>
                    {statusLabel(r.status)}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <h2 className="text-xl font-bold mb-1 flex items-center gap-2">
          <FileText size={20} /> Засчитанные контракты
        </h2>
        <p className="text-sm text-gray-500 mb-3">
          Семейные и личные контракты, которые идут в повышение. Повтор в тот же день не считается.
        </p>
        {isStaff && (
          <input
            value={creditUser}
            onChange={(e) => setCreditUser(e.target.value)}
            placeholder="Discord ID участника (пусто — все)"
            className="input w-full max-w-md mb-3"
          />
        )}
        {credits.length === 0 ? (
          <p className="text-gray-500">Засчитанных контрактов нет.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-gray-500">
                <tr>
                  <th className="text-left p-2">Дата</th>
                  <th className="text-left p-2">Тип</th>
                  <th className="text-left p-2">Ветка</th>
                  <th className="text-left p-2">Сумма</th>
                  <th className="text-left p-2">Контракт</th>
                </tr>
              </thead>
              <tbody>
                {credits.map((cr) => (
                  <tr key={cr.id} className="border-t border-gray-100 dark:border-dark-700">
                    <td className="p-2">{cr.day}</td>
                    <td className="p-2">{cr.type}</td>
                    <td className="p-2">{cr.kind === 'tuning' ? 'личный' : 'семейный'}</td>
                    <td className="p-2">{cr.price ?? 0}</td>
                    <td className="p-2">
                      {cr.contract_id
                        ? <Link className="text-primary-600 hover:underline" to={`/contracts/${cr.contract_id}`}>#{cr.contract_id}</Link>
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {isStaff && (
        <div className="flex items-center gap-2 text-sm text-gray-500">
          <Hand size={16} /> Проверяющий берёт отчёт в работу; принять/отклонить может он или владелец.
        </div>
      )}
    </div>
  );
}
