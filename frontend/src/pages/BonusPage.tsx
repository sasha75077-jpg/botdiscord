import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { bonusApi, contractsApi, asArray } from '@/lib/api';
import { useAuthStore } from '@/store/authStore';
import { Award, Send, Download, CheckCircle, XCircle, CalendarDays, RefreshCw } from 'lucide-react';
import { Link } from 'react-router-dom';

function weekLocked(weekEnd: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekEnd || '')) return false;
  const end = Date.parse(weekEnd + 'T00:00:00Z');
  const nowMsk = Date.now() + 3 * 3600000;
  const today = new Date(nowMsk);
  today.setUTCHours(0, 0, 0, 0);
  return today.getTime() > end;
}

function mskWeek(offset = 0): { start: string; end: string } {
  const now = new Date(Date.now() + 3 * 3600000);
  const day = (now.getUTCDay() + 6) % 7;
  const mon = new Date(Date.UTC(
    now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - day + offset * 7
  ));
  const sun = new Date(mon.getTime() + 6 * 86400000);
  return { start: mon.toISOString().slice(0, 10), end: sun.toISOString().slice(0, 10) };
}

function ruDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso || '';
}

const WEEKS = [
  { offset: -1, label: 'Прошлая' },
  { offset: 0, label: 'Текущая' },
  { offset: 1, label: 'Следующая' },
];

export default function BonusPage() {
  const { user } = useAuthStore();
  const queryClient = useQueryClient();
  const guildId = user?.guild_id || '';
  const isOwner = user?.role === 'owner';
  const isAdmin = isOwner || user?.role === 'admin';
  const isStaff = isAdmin || user?.role === 'recruiter';
  const [filterUser, setFilterUser] = useState('');
  const [msg, setMsg] = useState('');
  const [weekOffset, setWeekOffset] = useState(0);
  const [scope, setScope] = useState<'all' | 'week'>('all');
  const [exportComment, setExportComment] = useState('');

  const week = mskWeek(weekOffset);
  const defaultComment = `премия за неделю с ${ruDate(week.start)} по ${ruDate(week.end)}`;
  const locked = weekLocked(week.end);

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['bonus', guildId] });
    queryClient.invalidateQueries({ queryKey: ['bonus-overview', guildId] });
    queryClient.invalidateQueries({ queryKey: ['bonus-preview', guildId] });
  };

  const { data, isLoading } = useQuery({
    queryKey: ['bonus', guildId, isStaff ? filterUser : 'mine'],
    queryFn: async () =>
      (await bonusApi.list(guildId, isStaff && filterUser ? { discord_id: filterUser } : {})).data,
    enabled: !!guildId,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: 10000,
  });

  const { data: overview, isLoading: overviewLoading, error: overviewError } = useQuery({
    queryKey: ['bonus-overview', guildId, scope, week.start, week.end],
    queryFn: async () =>
      (await bonusApi.overview(guildId, {
        week_start: week.start,
        week_end: week.end,
        all: scope === 'all' ? 1 : 0,
      })).data,
    enabled: !!guildId && isAdmin,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: 10000,
  });

  const submit = useMutation({
    mutationFn: (recipient?: string) => bonusApi.submit(guildId, {
      recipient_discord_id: recipient || undefined,
    }),
    onSuccess: (res: any) => {
      const calc = res?.data?.calc;
      setMsg(calc
        ? `✅ Подано: контрактов ${calc.count ?? 0}, база ${calc.contracts}, ранг +${calc.rank}, тюнинг +${calc.tuning}, итого ${calc.total}`
        : '✅ Премия подана');
      invalidateAll();
    },
    onError: (e: any) => setMsg(e.response?.data?.error || 'Ошибка подачи'),
  });
  const decide = useMutation({
    mutationFn: ({ id, accepted }: { id: number; accepted: boolean }) =>
      accepted ? bonusApi.approve(guildId, id) : bonusApi.reject(guildId, id),
    onSuccess: (res: any) => {
      const calc = res?.data?.calc;
      setMsg(calc
        ? `✅ Принято: контракты ${calc.contracts}, ранг +${calc.rank}, тюнинг +${calc.tuning}, итого ${calc.total}`
        : '✅ Решение сохранено');
      invalidateAll();
    },
    onError: (e: any) => setMsg(e.response?.data?.error || 'Ошибка решения'),
  });
  const { data: myContracts } = useQuery({
    queryKey: ['my-approved', guildId],
    queryFn: async () => (await contractsApi.list(guildId, { status: 'approved', limit: 200 })).data,
    enabled: !!guildId && !isStaff,
    staleTime: 0,
    refetchInterval: 10000,
  });

  const { data: preview } = useQuery({
    queryKey: ['bonus-preview', guildId],
    queryFn: async () => (await bonusApi.preview(guildId)).data,
    enabled: !!guildId,
    staleTime: 0,
    refetchInterval: 10000,
  });

  function dayOf(createdAt: string): string {
    const s = (createdAt || '').trim();
    let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    m = /^(\d{2})\.(\d{2})\.(\d{4})/.exec(s);
    if (m) return `${m[3]}-${m[2]}-${m[1]}`;
    return '';
  }

  const myWeek = ((Array.isArray(myContracts) ? myContracts : []) as any[]).filter(
    (c: any) => dayOf(c.created_at || '') >= week.start
  );
  const myWeekSum = myWeek.reduce((s: number, c: any) => s + Number(c.price || 0), 0);

  const reports: any[] = Array.isArray(data) ? data : [];
  const weekSumReports = reports
    .filter((r: any) => r.status === 'approved')
    .reduce((s: number, r: any) => s + Number(r.amount || 0), 0);
  const weekCountReports = reports.filter((r: any) => r.status === 'approved').length;

  const totalContracts = isAdmin && overview ? Number(overview.total_contracts || 0) : weekCountReports;
  const totalContractsSum = isAdmin && overview
    ? Number(overview.total_contracts_sum || 0)
    : myWeekSum;
  const totalBonus = isAdmin && overview
    ? Number(overview.total_bonus || 0)
    : weekSumReports;
  const approvedCount = isAdmin && overview
    ? Number(overview.approved_count || 0)
    : weekCountReports;
  const overviewUsers: any[] = asArray(overview?.users);
  const scopeLabel = scope === 'all'
    ? 'все недели'
    : `${ruDate(week.start)} — ${ruDate(week.end)}`;

  const exportTXT = () => {
    const params = new URLSearchParams();
    params.set('week_start', week.start);
    params.set('week_end', week.end);
    params.set('comment', exportComment.trim() || defaultComment);
    const token = localStorage.getItem('access_token');
    fetch(`${import.meta.env.VITE_API_URL}/guilds/${guildId}/bonus/export?${params}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    }).then(async (r) => {
      if (!r.ok) {
        const j = await r.json().catch(() => ({}));
        setMsg(j.error || 'Ошибка выгрузки');
        return;
      }
      const blob = await r.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `bonus_${week.start}_${week.end}.txt`;
      a.click();
      URL.revokeObjectURL(a.href);
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h1 className="text-3xl font-bold flex items-center gap-2">
          <Award size={28} /> {isStaff ? 'Премии' : 'Мои премии'}
        </h1>
        <button
          onClick={() => submit.mutate()}
          disabled={submit.isPending || locked || weekOffset !== 0}
          className="btn btn-primary flex items-center gap-2 disabled:opacity-40"
          title={weekOffset !== 0 ? 'Подача только за текущую неделю' : locked ? 'Неделя закрыта' : ''}
        >
          <Send size={18} /> Подать за неделю
        </button>
      </div>

      {msg && <div className="p-3 bg-red-50 border border-red-300 text-red-800 rounded-lg">{msg}</div>}
      {isAdmin && overviewError && (
        <div className="p-3 bg-red-50 border border-red-300 text-red-800 rounded-lg">
          Не удалось загрузить сводку: {(overviewError as any)?.response?.data?.error || 'попробуй обновить'}
        </div>
      )}

      <div className="card">
        <div className="flex items-center gap-2 mb-3 flex-wrap">
          <CalendarDays size={18} className="text-gray-500" />
          <span className="font-medium">Неделя: {ruDate(week.start)} — {ruDate(week.end)}</span>
          <div className="flex gap-1 ml-auto">
            {WEEKS.map((w) => (
              <button
                key={w.offset}
                onClick={() => { setWeekOffset(w.offset); setExportComment(''); }}
                className={`px-3 py-1.5 rounded-lg text-sm font-medium ${
                  weekOffset === w.offset
                    ? 'bg-primary-600 text-white'
                    : 'bg-gray-100 dark:bg-dark-700 text-gray-700 dark:text-gray-300'
                }`}
              >
                {w.label}
              </button>
            ))}
          </div>
          {isAdmin && (
            <div className="flex gap-1">
              <button
                onClick={() => setScope('all')}
                className={`px-3 py-1.5 rounded-lg text-sm font-medium ${
                  scope === 'all'
                    ? 'bg-primary-600 text-white'
                    : 'bg-gray-100 dark:bg-dark-700 text-gray-700 dark:text-gray-300'
                }`}
              >
                Все недели
              </button>
              <button
                onClick={() => setScope('week')}
                className={`px-3 py-1.5 rounded-lg text-sm font-medium ${
                  scope === 'week'
                    ? 'bg-primary-600 text-white'
                    : 'bg-gray-100 dark:bg-dark-700 text-gray-700 dark:text-gray-300'
                }`}
              >
                Только неделя
              </button>
            </div>
          )}
          <button
            onClick={() => { invalidateAll(); queryClient.invalidateQueries({ queryKey: ['my-approved', guildId] }); }}
            title="Обновить"
            className="btn btn-secondary text-sm flex items-center gap-1"
          >
            <RefreshCw size={15} /> Обновить
          </button>
        </div>
        <p className="text-sm text-gray-500">
          Премия собирается только за текущую неделю. После понедельника 00:00 МСК неделя закрыта:
          принимать/отклонять нельзя, контракты в выплату не идут. Сумма считается как в боте:
          база контрактов + надбавка за ранг + надбавка за тюнинг.
        </p>
      </div>

      <div className="card bg-gradient-to-br from-green-50 to-green-100 dark:from-green-900/20 dark:to-green-800/20 border-green-200 dark:border-green-800">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div>
            <p className="text-xs text-green-700 dark:text-green-300">Принятых контрактов ({scopeLabel})</p>
            <p className="text-2xl font-bold text-green-900 dark:text-green-100">{totalContracts}</p>
          </div>
          <div>
            <p className="text-xs text-green-700 dark:text-green-300">Сумма контрактов</p>
            <p className="text-2xl font-bold text-green-900 dark:text-green-100">{totalContractsSum.toLocaleString('ru-RU')}</p>
          </div>
          <div>
            <p className="text-xs text-green-700 dark:text-green-300">Принятых премий ({scopeLabel})</p>
            <p className="text-2xl font-bold text-green-900 dark:text-green-100">{approvedCount}</p>
          </div>
          <div>
            <p className="text-xs text-green-700 dark:text-green-300">Общая сумма премий</p>
            <p className="text-2xl font-bold text-green-900 dark:text-green-100">{totalBonus.toLocaleString('ru-RU')}</p>
          </div>
        </div>
      </div>

      {preview && weekOffset === 0 && (
        <div className="card bg-gradient-to-br from-purple-50 to-purple-100 dark:from-purple-900/20 dark:to-purple-800/20 border-purple-200 dark:border-purple-800">
          <p className="text-sm font-medium">
            Предпросмотр недели {preview.week_start}..{preview.week_end}: контрактов {preview.count ?? 0}
            {preview.byType ? ` (${Object.entries(preview.byType).map(([k, v]) => `${k}: ${v}`).join(', ')})` : ''}
          </p>
          <p className="text-sm mt-1">
            База {preview.contracts} • ранг +{preview.rank} • тюнинг +{preview.tuning} • итого {preview.total}
          </p>
        </div>
      )}

      {!isStaff && (
        <div className="card bg-gradient-to-br from-blue-50 to-blue-100 dark:from-blue-900/20 dark:to-blue-800/20 border-blue-200 dark:border-blue-800">
          <p className="text-sm text-blue-700 dark:text-blue-300 font-medium">
            Принято за неделю: {myWeek.length} • на сумму {myWeekSum.toLocaleString('ru-RU')}
          </p>
          {myWeek.length > 0 ? (
            <ul className="mt-2 space-y-1 text-sm">
              {myWeek.map((c: any) => (
                <li key={c.id}>
                  <Link to={`/contracts/${c.id}`} className="hover:underline">#{c.id}</Link>{' '}
                  • {c.contract_type} • {c.price} • {(c.created_at || '').slice(0, 10)}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-gray-500 mt-1">Пока пусто — прими участие и подай премию.</p>
          )}
        </div>
      )}

      {isAdmin && (
        <>
          <div className="card">
            <h2 className="text-xl font-bold mb-3">Выгрузка txt (только принятые)</h2>
            <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-3 items-end">
              <div>
                <label className="block text-sm font-medium mb-1">Комментарий в файле</label>
                <input
                  value={exportComment}
                  onChange={(e) => setExportComment(e.target.value)}
                  placeholder={defaultComment}
                  className="input w-full"
                />
              </div>
              <button onClick={exportTXT} className="btn btn-primary flex items-center gap-2 h-[42px]">
                <Download size={18} /> Скачать txt
              </button>
            </div>
            <p className="text-sm text-gray-500 mt-2">
              В файле для каждого принятого: статик, сумма, комментарий «{defaultComment}».
              Неделя выбирается кнопками выше.
            </p>
          </div>

          <div className="card">
            <div className="flex items-center justify-between gap-3 flex-wrap mb-3">
              <h2 className="text-xl font-bold">Пользователи с принятыми контрактами</h2>
              <span className="text-sm text-gray-500">{overviewUsers.length} чел.</span>
            </div>
            {overviewLoading ? (
              <p className="text-gray-500">Загрузка...</p>
            ) : overviewUsers.length === 0 ? (
              <p className="text-gray-500">
                {scope === 'all'
                  ? 'Пока нет пользователей с принятыми контрактами.'
                  : `За неделю ${scopeLabel} принятых контрактов нет.`}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-gray-500 border-b dark:border-dark-600">
                      <th className="py-2 pr-3">Пользователь</th>
                      <th className="py-2 pr-3">Статик</th>
                      <th className="py-2 pr-3">Контрактов</th>
                      <th className="py-2 pr-3">Сумма контрактов</th>
                      <th className="py-2 pr-3">Премия</th>
                      <th className="py-2 pr-3">Неделя</th>
                      <th className="py-2 pr-3">История</th>
                      <th className="py-2">Действие</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overviewUsers.map((u: any) => {
                      const r = u.report;
                      const list: any[] = Array.isArray(u.reports) ? u.reports : [];
                      const status = r?.status || 'не подана';
                      const reportLocked = weekLocked(r?.week_end || '');
                      return (
                        <tr key={u.discord_id} className="border-b dark:border-dark-700 last:border-0">
                          <td className="py-2 pr-3">
                            <span className="font-medium">{u.person?.username || u.discord_id}</span>
                            <span className="block text-xs text-gray-500 font-mono">{u.discord_id}</span>
                          </td>
                          <td className="py-2 pr-3 font-mono">{u.static || '—'}</td>
                          <td className="py-2 pr-3">{u.contracts_count}</td>
                          <td className="py-2 pr-3">{Number(u.contracts_sum || 0).toLocaleString('ru-RU')}</td>
                          <td className="py-2 pr-3">
                            <span className={`px-2 py-1 rounded-full text-xs ${
                              status === 'approved'
                                ? 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300'
                                : status === 'rejected'
                                  ? 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300'
                                  : status === 'pending'
                                    ? 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-300'
                                    : 'bg-gray-100 text-gray-700 dark:bg-dark-700 dark:text-gray-300'
                            }`}>
                              {status}{r?.amount ? ` • ${r.amount}` : ''}
                            </span>
                            {Number(u.rejected_count || 0) > 0 && (
                              <span className="block text-xs text-red-500 mt-1">
                                Отклонений: {u.rejected_count}
                              </span>
                            )}
                            {r?.status === 'rejected' && r?.reason && (
                              <span className="block text-xs text-red-500 mt-1">{r.reason}</span>
                            )}
                          </td>
                          <td className="py-2 pr-3 text-xs">
                            {r?.week_start || r?.week_end
                              ? `${r.week_start ? ruDate(r.week_start) : '—'} — ${r.week_end ? ruDate(r.week_end) : '—'}`
                              : '—'}
                          </td>
                          <td className="py-2 pr-3">
                            {list.length ? (
                              <details className="text-xs">
                                <summary className="cursor-pointer text-primary-600 dark:text-primary-400">
                                  Все ({list.length})
                                </summary>
                                <ul className="mt-1 space-y-1">
                                  {list.map((h: any) => (
                                    <li key={h.id} className="text-gray-600 dark:text-gray-400">
                                      #{h.id} • {h.status} • {h.week_start ? ruDate(h.week_start) : '—'}..
                                      {h.week_end ? ruDate(h.week_end) : '—'} • {h.amount ?? 0}
                                    </li>
                                  ))}
                                </ul>
                              </details>
                            ) : (
                              <span className="text-gray-500">Не подавалась</span>
                            )}
                          </td>
                          <td className="py-2">
                            <div className="flex gap-2 flex-wrap">
                              {u.can_submit && (!r || r.status === 'rejected') && (
                                <button
                                  onClick={() => submit.mutate(u.discord_id)}
                                  disabled={submit.isPending || locked}
                                  className="btn btn-secondary text-xs flex items-center gap-1 disabled:opacity-40"
                                  title={locked ? 'Неделя закрыта' : ''}
                                >
                                  <Send size={13} /> {r ? 'Повторно подать' : 'Подать'}
                                </button>
                              )}
                              {r?.status === 'pending' && (
                                reportLocked ? (
                                  <span className="text-xs text-gray-500">Неделя закрыта</span>
                                ) : (
                                  <>
                                    <button
                                      onClick={() => decide.mutate({ id: r.id, accepted: true })}
                                      disabled={decide.isPending}
                                      className="btn btn-primary text-xs flex items-center gap-1"
                                    >
                                      <CheckCircle size={13} /> Принять
                                    </button>
                                    <button
                                      onClick={() => decide.mutate({ id: r.id, accepted: false })}
                                      disabled={decide.isPending}
                                      className="btn btn-secondary text-xs flex items-center gap-1"
                                    >
                                      <XCircle size={13} /> Отклонить
                                    </button>
                                  </>
                                )
                              )}
                              {r?.status === 'approved' && (
                                <span className="text-xs text-green-600 dark:text-green-400">Выплачена</span>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {isStaff && (
        <div className="card">
          <label className="block text-sm font-medium mb-2">Фильтр по пользователю (Discord ID)</label>
          <input
            value={filterUser}
            onChange={(e) => setFilterUser(e.target.value.trim())}
            placeholder="Оставь пустым — все"
            className="input w-full max-w-md"
          />
        </div>
      )}

      {isLoading ? (
        <p className="text-gray-500">Загрузка...</p>
      ) : reports.length === 0 ? (
        <div className="card text-center py-12 text-gray-500">Пока пусто.</div>
      ) : (
        <div className="space-y-3">
          {reports.map((r: any) => {
            let contracts: any[] = [];
            try {
              const parsed = JSON.parse(r.contracts_json || '[]');
              contracts = asArray(parsed);
            } catch { /* ignore */ }
            const reportLocked = weekLocked(r.week_end);
            return (
              <div key={r.id} className="card">
                <div className="flex items-center justify-between flex-wrap gap-2 mb-2">
                  <p className="font-semibold">
                    💰 Премия #{r.id} • {r.person?.username || r.discord_id || r.recipient_discord_id}
                    {r.external_id && !String(r.external_id).startsWith('site:') ? ` • Discord #${r.external_id}` : ''}
                  </p>
                  <span className="px-3 py-1 rounded-full text-xs font-medium bg-gray-100 dark:bg-dark-700">
                    {r.status} • {r.week_start}..{r.week_end} • {r.amount}
                    {reportLocked && r.status === 'pending' ? ' • неделя закрыта' : ''}
                    {r.status === 'rejected' && r.reason ? ` • ${r.reason}` : ''}
                  </span>
                </div>
                {contracts.length > 0 ? (
                  <details className="mt-1 text-sm">
                    <summary className="cursor-pointer text-primary-600 dark:text-primary-400">
                      Какие контракты ({contracts.length})
                    </summary>
                    <ul className="mt-1 space-y-1 text-gray-600 dark:text-gray-400">
                      {contracts.map((c: any, i: number) => (
                        <li key={i}>
                          <Link to={`/contracts/${c.contract_id ?? c.id}`} className="hover:underline">
                            #{c.contract_id ?? c.id}
                          </Link>{' '}
                          • {c.contract_type} • {c.amount ?? c.price ?? 0}
                          {c.note ? ` • ${c.note}` : ''}
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : (
                  <p className="text-sm text-gray-500">Без контрактов.</p>
                )}
                {isAdmin && r.status === 'pending' && (
                  <div className="flex gap-2 mt-3">
                    {reportLocked ? (
                      <p className="text-sm text-gray-500">Неделя закрыта — решать нельзя.</p>
                    ) : (
                      <>
                        <button onClick={() => decide.mutate({ id: r.id, accepted: true })} className="btn btn-primary text-sm flex items-center gap-2">
                          <CheckCircle size={16} /> Принять
                        </button>
                        <button onClick={() => decide.mutate({ id: r.id, accepted: false })} className="btn btn-secondary text-sm flex items-center gap-2">
                          <XCircle size={16} /> Отклонить
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
