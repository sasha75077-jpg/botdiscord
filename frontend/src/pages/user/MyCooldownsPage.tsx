import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { activationsApi, asArray } from '@/lib/api';
import { useAuthStore } from '@/store/authStore';
import { Timer, AlertTriangle, CheckCircle } from 'lucide-react';

function useNow() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  return now;
}

function leftText(seconds: number) {
  if (!seconds || seconds <= 0) return 'Готово';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return [h ? `${h}ч` : '', m ? `${m}м` : '', `${s}с`].filter(Boolean).join(' ');
}

export default function MyCooldownsPage() {
  const { user } = useAuthStore();
  const guildId = user?.guild_id || '';
  const queryClient = useQueryClient();
  const now = useNow();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [editId, setEditId] = useState<number | null>(null);
  const [editHours, setEditHours] = useState('0');
  const [editMinutes, setEditMinutes] = useState('30');

  const { data } = useQuery({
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

  const rows: any[] = asArray(data?.activations);
  const personal: any[] = asArray(configData?.personal_types);
  const myRows = rows.filter((r) => r.scope === 'personal' && r.discord_id === user?.discord_id);

  const activate = useMutation({
    mutationFn: (contractType: string) => activationsApi.activate(guildId, { contract_type: contractType }),
    onSuccess: () => {
      setMsg({ ok: true, text: 'Личный контракт активирован — оповещение отправлено в Discord' });
      queryClient.invalidateQueries({ queryKey: ['contract-activations', guildId] });
    },
    onError: (e: any) => setMsg({ ok: false, text: e.response?.data?.error || 'Ошибка' }),
  });
  const complete = useMutation({
    mutationFn: (id: number) => activationsApi.complete(guildId, { id }),
    onSuccess: () => {
      setMsg({ ok: true, text: 'Контракт завершён, откат запущен' });
      queryClient.invalidateQueries({ queryKey: ['contract-activations', guildId] });
    },
    onError: (e: any) => setMsg({ ok: false, text: e.response?.data?.error || 'Ошибка' }),
  });
  const editCd = useMutation({
    mutationFn: () => activationsApi.editCooldown(guildId, editId!, Number(editHours) || 0, Number(editMinutes) || 0, user?.discord_id),
    onSuccess: () => {
      setMsg({ ok: true, text: 'Личный КД изменён' });
      setEditId(null);
      queryClient.invalidateQueries({ queryKey: ['contract-activations', guildId] });
    },
    onError: (e: any) => setMsg({ ok: false, text: e.response?.data?.error || 'Ошибка' }),
  });

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold flex items-center gap-2"><Timer size={28} /> Мои контракты и КД</h1>

      {msg && (
        <div className={`p-3 rounded-lg border flex items-center gap-2 ${msg.ok
          ? 'bg-green-50 border-green-300 text-green-800 dark:bg-green-900/20 dark:border-green-800 dark:text-green-200'
          : 'bg-red-50 border-red-300 text-red-800 dark:bg-red-900/20 dark:border-red-800 dark:text-red-200'}`}>
          {msg.ok ? <CheckCircle size={18} /> : <AlertTriangle size={18} />}{msg.text}
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {personal.map((t: any) => {
          const active = myRows.find((r) => r.contract_type === t.type && r.status === 'active');
          const cd = myRows.find((r) => r.contract_type === t.type && r.status === 'completed');
          const left = cd ? Math.max(0, Math.ceil((Date.parse(cd.cooldown_until || '') - now) / 1000)) : 0;
          return (
            <div className="card space-y-2" key={t.type}>
              <p className="font-semibold">{t.label} <span className="text-xs text-gray-500">(личный)</span></p>
              <p className={`text-2xl font-bold tabular-nums ${left > 0 ? 'text-orange-600' : 'text-green-600'}`}>
                {active ? 'Активен' : leftText(left)}
              </p>
              {active ? (
                <button className="btn btn-primary" disabled={complete.isPending} onClick={() => complete.mutate(active.id)}>
                  Завершить контракт
                </button>
              ) : (
                <button className="btn btn-secondary" disabled={left > 0 || activate.isPending} onClick={() => activate.mutate(t.type)}>
                  {left > 0 ? 'Ожидаем откат' : 'Взять личный контракт'}
                </button>
              )}
              {cd && left > 0 && (
                <div className="space-y-2 pt-2 border-t border-gray-200 dark:border-dark-700">
                  <button className="btn btn-secondary btn-sm" onClick={() => {
                    setEditId(cd.id);
                    setEditHours(String(Math.floor((Date.parse(cd.cooldown_until || '') - now) / 3600000)));
                    setEditMinutes(String(Math.floor(((Date.parse(cd.cooldown_until || '') - now) % 3600000) / 60000)));
                  }}>
                    Изменить свой КД
                  </button>
                  {editId === cd.id && (
                    <div className="flex flex-wrap items-end gap-2">
                      <div>
                        <label className="block text-sm font-medium mb-1">Часы</label>
                        <input className="input w-20" type="number" min="0" max="168" value={editHours} onChange={(e) => setEditHours(e.target.value)} />
                      </div>
                      <div>
                        <label className="block text-sm font-medium mb-1">Минуты</label>
                        <input className="input w-20" type="number" min="0" max="59" value={editMinutes} onChange={(e) => setEditMinutes(e.target.value)} />
                      </div>
                      <button className="btn btn-primary btn-sm" disabled={editCd.isPending || ((Number(editHours) || 0) === 0 && (Number(editMinutes) || 0) === 0)} onClick={() => editCd.mutate()}>
                        Применить
                      </button>
                      <button className="btn btn-secondary btn-sm" onClick={() => setEditId(null)}>Отмена</button>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
