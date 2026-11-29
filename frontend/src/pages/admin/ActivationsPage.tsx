import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { activationsApi, guildsApi, asArray } from '@/lib/api';
import { useAuthStore } from '@/store/authStore';
import { Activity, AlertTriangle, CheckCircle, RotateCcw, Bell, Plus } from 'lucide-react';

const SET = {
  channel: 'contracts_activation_channel_id',
  ping: 'contracts_activation_ping_role_id',
  auto: 'contracts_activation_auto_notify',
  interval: 'contracts_activation_interval_min',
  cdChannel: 'contracts_cd_notify_channel_id',
  cdRole: 'contracts_cd_notify_role_id',
};

function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(t);
  }, [intervalMs]);
  return now;
}

function leftText(iso: string | null | undefined, now: number) {
  if (!iso) return '—';
  const s = Math.ceil((Date.parse(iso) - now) / 1000);
  if (!Number.isFinite(s) || s <= 0) return 'Готово';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return [h ? `${h}ч` : '', m ? `${m}м` : '', `${sec}с`].filter(Boolean).join(' ');
}

export default function ActivationsPage() {
  const { user } = useAuthStore();
  const { guildId: paramGuildId } = useParams();
  const guildId = paramGuildId || user?.guild_id || '';
  const queryClient = useQueryClient();
  const now = useNow();

  const [type, setType] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [editId, setEditId] = useState<number | null>(null);
  const [editHours, setEditHours] = useState('0');
  const [editMinutes, setEditMinutes] = useState('0');

  const [channel, setChannel] = useState('');
  const [ping, setPing] = useState('');
  const [auto, setAuto] = useState(false);
  const [interval, setIntervalMin] = useState('15');
  const [cdChannel, setCdChannel] = useState('');
  const [cdRole, setCdRole] = useState('');

  const { data: listData, isLoading } = useQuery({
    queryKey: ['contract-activations', guildId],
    queryFn: async () => (await activationsApi.list(guildId)).data,
    enabled: !!guildId,
    staleTime: 0,
    refetchInterval: 10000,
  });
  const { data: configData } = useQuery({
    queryKey: ['contract-activations-config', guildId],
    queryFn: async () => (await activationsApi.config(guildId)).data,
    enabled: !!guildId,
  });
  const { data: settingsData } = useQuery({
    queryKey: ['guild-settings', guildId],
    queryFn: async () => (await guildsApi.getSettings(guildId)).data,
    enabled: !!guildId,
  });
  const { data: channelsData } = useQuery({
    queryKey: ['discord-channels', guildId],
    queryFn: async () => (await guildsApi.discordChannels(guildId)).data,
    enabled: !!guildId,
  });
  const { data: rolesData } = useQuery({
    queryKey: ['discord-roles', guildId],
    queryFn: async () => (await guildsApi.discordRoles(guildId)).data,
    enabled: !!guildId,
  });

  useEffect(() => {
    const s = settingsData?.settings || {};
    setChannel(s[SET.channel] || '');
    setPing(s[SET.ping] || '');
    setAuto(s[SET.auto] === '1' || s[SET.auto] === 'true');
    setIntervalMin(s[SET.interval] || '15');
    setCdChannel(s[SET.cdChannel] || '');
    setCdRole(s[SET.cdRole] || '');
  }, [settingsData]);

  const types: any[] = asArray(configData?.contract_types);
  const rows: any[] = asArray(listData?.activations);
  const channels: any[] = asArray(channelsData?.channels);
  const roles: any[] = asArray(rolesData?.roles);

  const selected = types.find((t) => t.type === type);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['contract-activations', guildId] });
    queryClient.invalidateQueries({ queryKey: ['guild-settings', guildId] });
  };

  const activate = useMutation({
    mutationFn: () => activationsApi.activate(guildId, { contract_type: type }),
    onSuccess: () => { setMsg({ ok: true, text: 'Контракт активирован, оповещение отправлено' }); invalidate(); },
    onError: (e: any) => setMsg({ ok: false, text: e.response?.data?.error || 'Ошибка активации' }),
  });
  const complete = useMutation({
    mutationFn: (id: number) => activationsApi.complete(guildId, { id }),
    onSuccess: () => { setMsg({ ok: true, text: 'Контракт завершён, КД запущен' }); invalidate(); },
    onError: (e: any) => setMsg({ ok: false, text: e.response?.data?.error || 'Ошибка' }),
  });
  const remind = useMutation({
    mutationFn: (id: number) => activationsApi.remind(guildId, id),
    onSuccess: () => setMsg({ ok: true, text: 'Оповещение отправлено' }),
    onError: (e: any) => setMsg({ ok: false, text: e.response?.data?.error || 'Ошибка' }),
  });
  const reset = useMutation({
    mutationFn: (id: number) => activationsApi.reset(guildId, id),
    onSuccess: () => { setMsg({ ok: true, text: 'КД сброшен, оповещение с пингом роли отправлено' }); invalidate(); },
    onError: (e: any) => setMsg({ ok: false, text: e.response?.data?.error || 'Ошибка' }),
  });
  const editCd = useMutation({
    mutationFn: () => activationsApi.editCooldown(guildId, editId!, Number(editHours) || 0, Number(editMinutes) || 0),
    onSuccess: () => { setMsg({ ok: true, text: 'КД изменён' }); setEditId(null); invalidate(); },
    onError: (e: any) => setMsg({ ok: false, text: e.response?.data?.error || 'Ошибка' }),
  });
  const save = useMutation({
    mutationFn: () => guildsApi.updateSettings(guildId, {
      [SET.channel]: channel,
      [SET.ping]: ping,
      [SET.auto]: auto ? '1' : '0',
      [SET.interval]: String(Math.max(1, Number(interval) || 15)),
      [SET.cdChannel]: cdChannel,
      [SET.cdRole]: cdRole,
    }),
    onSuccess: () => { setMsg({ ok: true, text: 'Настройки сохранены' }); invalidate(); },
    onError: (e: any) => setMsg({ ok: false, text: e.response?.data?.error || 'Ошибка' }),
  });

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold flex items-center gap-2"><Activity size={28} /> Активации контрактов</h1>

      {msg && (
        <div className={`p-3 rounded-lg border flex items-center gap-2 ${msg.ok
          ? 'bg-green-50 border-green-300 text-green-800 dark:bg-green-900/20 dark:border-green-800 dark:text-green-200'
          : 'bg-red-50 border-red-300 text-red-800 dark:bg-red-900/20 dark:border-red-800 dark:text-red-200'}`}>
          {msg.ok ? <CheckCircle size={18} /> : <AlertTriangle size={18} />}{msg.text}
        </div>
      )}

      <div className="card space-y-4">
        <h2 className="text-xl font-bold flex items-center gap-2"><Plus size={20} /> Активировать контракт</h2>
        <div className="grid gap-3 md:grid-cols-3">
          <div>
            <label className="block text-sm font-medium mb-1">Тип контракта</label>
            <select className="input w-full" value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">— выберите —</option>
              {types.map((t: any) => <option key={t.type} value={t.type}>{t.label} · {t.scope === 'personal' ? 'личный' : 'гос'}</option>)}
            </select>
          </div>
        </div>
        <button className="btn btn-primary" disabled={!type || activate.isPending}
          onClick={() => activate.mutate()}>
          Активировать и оповестить
        </button>
        {selected && <p className="text-sm text-gray-500">КД после завершения: {Math.round(selected.cooldown_seconds / 60)} мин.</p>}
      </div>

      <div className="card">
        <h2 className="text-xl font-bold mb-3">Активные и откаты</h2>
        {isLoading ? <p className="text-gray-500">Загрузка...</p> : rows.length === 0 ? (
          <p className="text-gray-500">Нет активных контрактов.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-gray-500 dark:text-gray-400">
                <tr><th className="py-2">Контракт</th><th>Статус</th><th>Кто активировал</th><th>КД</th><th></th></tr>
              </thead>
              <tbody>
                {rows.map((r: any) => (
                  <tr key={r.id} className="border-t border-gray-200 dark:border-dark-700">
                    <td className="py-2 font-medium">{r.contract_label}</td>
                    <td>
                      <span className={`px-2 py-1 rounded-full text-xs ${r.status === 'active'
                        ? 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300'
                        : 'bg-gray-200 text-gray-700 dark:bg-dark-600 dark:text-gray-300'}`}>
                        {r.status === 'active' ? 'Активен' : 'В откате'}
                      </span>
                    </td>
                    <td>{r.activated_by ? `<@${r.activated_by}>` : '—'}</td>
                    <td className="tabular-nums">{r.status === 'active' ? '—' : leftText(r.cooldown_until, now)}</td>
                    <td className="flex flex-wrap gap-2 py-2">
                      {(() => {
                        const canChange = r.scope !== 'personal' || r.activated_by === user?.discord_id;
                        return r.status === 'active' ? (
                          <>
                            <button className="btn btn-secondary btn-sm" disabled={remind.isPending} onClick={() => remind.mutate(r.id)}>Напомнить</button>
                            <button className="btn btn-primary btn-sm" disabled={!canChange || complete.isPending} onClick={() => complete.mutate(r.id)}>Завершён</button>
                          </>
                        ) : (
                          <>
                            <button className="btn btn-secondary btn-sm" disabled={!canChange} onClick={() => { setEditId(r.id); setEditHours('0'); setEditMinutes('30'); }}>Изменить КД</button>
                            <button className="btn btn-secondary btn-sm" disabled={!canChange || reset.isPending} onClick={() => reset.mutate(r.id)}><RotateCcw size={14} /> Сбросить КД</button>
                          </>
                        );
                      })()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {editId !== null && (
          <div className="mt-4 p-3 rounded-lg border border-gray-200 dark:border-dark-700 flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-sm font-medium mb-1">Часы</label>
              <input className="input w-24" type="number" min="0" max="168" value={editHours} onChange={(e) => setEditHours(e.target.value)} />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Минуты</label>
              <input className="input w-24" type="number" min="0" max="59" value={editMinutes} onChange={(e) => setEditMinutes(e.target.value)} />
            </div>
            <button className="btn btn-primary" disabled={editCd.isPending || ((Number(editHours) || 0) === 0 && (Number(editMinutes) || 0) === 0)}
              onClick={() => editCd.mutate()}>
              Применить КД
            </button>
            <button className="btn btn-secondary" onClick={() => setEditId(null)}>Отмена</button>
            <span className="text-sm text-gray-500">Новый откат отсчитывается с текущего момента.</span>
          </div>
        )}
      </div>

      <div className="card space-y-4">
        <h2 className="text-xl font-bold flex items-center gap-2"><Bell size={20} /> Оповещения</h2>
        <div className="grid gap-3 md:grid-cols-2">
          <div>
            <label className="block text-sm font-medium mb-1">Канал активных контрактов (гос)</label>
            <select className="input w-full" value={channel} onChange={(e) => setChannel(e.target.value)}>
              <option value="">— не выбран —</option>
              {channels.map((ch: any) => <option key={ch.id} value={ch.id}># {ch.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Роль для упоминания</label>
            <select className="input w-full" value={ping} onChange={(e) => setPing(e.target.value)}>
              <option value="">— не выбрана —</option>
              {roles.map((r: any) => <option key={r.id} value={r.id}>@ {r.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Канал окончания КД</label>
            <select className="input w-full" value={cdChannel} onChange={(e) => setCdChannel(e.target.value)}>
              <option value="">— не выбран —</option>
              {channels.map((ch: any) => <option key={ch.id} value={ch.id}># {ch.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Роль для окончания КД</label>
            <select className="input w-full" value={cdRole} onChange={(e) => setCdRole(e.target.value)}>
              <option value="">— не выбрана —</option>
              {roles.map((r: any) => <option key={r.id} value={r.id}>@ {r.name}</option>)}
            </select>
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
          Повторять оповещение, пока контракт активен (по умолчанию выключено)
        </label>
        <div>
          <label className="block text-sm font-medium mb-1">Интервал повтора, минут</label>
          <input className="input w-40" type="number" min="1" value={interval} onChange={(e) => setIntervalMin(e.target.value)} />
        </div>
        <button className="btn btn-primary" disabled={save.isPending} onClick={() => save.mutate()}>Сохранить настройки</button>
      </div>
    </div>
  );
}
