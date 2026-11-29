import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ranksApi, guildsApi, asArray } from '@/lib/api';
import { useAuthStore } from '@/store/authStore';
import { useGuildParamSync } from '@/hooks/useGuildParamSync';
import { TrendingUp, Plus, Trash2, Save, CheckCircle, AlertTriangle } from 'lucide-react';

export default function RanksPage() {
  const { user } = useAuthStore();
  const queryClient = useQueryClient();
  // Глубокая ссылка на чужой сервер → переключение сессии (см. хук).
  useGuildParamSync();
  const { guildId: paramGuildId } = useParams<{ guildId: string }>();
  const guildId = paramGuildId ?? user?.guild_id ?? '';
  const isOwner = user?.role === 'owner';
  const canEdit = isOwner || user?.role === 'admin';
  const [newName, setNewName] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const { data } = useQuery({
    queryKey: ['ranks', guildId],
    queryFn: async () => (await ranksApi.list(guildId)).data,
    enabled: !!guildId,
  });
  const { data: reqData } = useQuery({
    queryKey: ['requirements', guildId],
    queryFn: async () => (await ranksApi.requirements(guildId)).data,
    enabled: !!guildId,
  });
  const { data: rolesData } = useQuery({
    queryKey: ['discord-roles', guildId],
    queryFn: async () => (await guildsApi.discordRoles(guildId)).data,
    enabled: !!guildId && canEdit,
  });

  const ranks: any[] = asArray(data?.ranks);
  const roles: any[] = asArray(rolesData?.roles);
  const [reqDraft, setReqDraft] = useState<any | null>(null);
  const reqs = reqDraft ?? reqData ?? { main: [], alt: [] };

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['ranks', guildId] });
    queryClient.invalidateQueries({ queryKey: ['requirements', guildId] });
  };

  // Привязка роли автоматически подставляет название ранга из Discord-роли,
  // чтобы «Newbie» и т.п. совпадали с ролью на сервере.
  const bind = useMutation({
    mutationFn: ({ id, role_id }: { id: number; role_id: string }) => {
      const selected = roles.find((ro: any) => String(ro.id) === role_id)
      return ranksApi.update(guildId, id, {
        role_id: role_id || null,
        ...(selected?.name ? { name: selected.name } : {}),
      })
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['ranks', guildId] }),
    onError: (e: any) => setMsg({ ok: false, text: e.response?.data?.error || 'Ошибка' }),
  });
  const rename = useMutation({
    mutationFn: ({ id, name }: { id: number; name: string }) =>
      ranksApi.update(guildId, id, { name }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['ranks', guildId] }),
    onError: (e: any) => setMsg({ ok: false, text: e.response?.data?.error || 'Ошибка переименования' }),
  });
  const create = useMutation({
    mutationFn: () =>
      ranksApi.create(guildId, { name: newName.trim(), sort_order: (ranks.length ? ranks[ranks.length - 1].sort_order : 0) + 1 }),
    onSuccess: () => {
      setNewName('');
      invalidate();
    },
    onError: (e: any) => setMsg({ ok: false, text: e.response?.data?.error || 'Ошибка' }),
  });
  const remove = useMutation({
    mutationFn: (id: number) => ranksApi.remove(guildId, id),
    onSuccess: invalidate,
    onError: (e: any) => setMsg({ ok: false, text: e.response?.data?.error || 'Ошибка' }),
  });
  const saveReq = useMutation({
    mutationFn: () => ranksApi.saveRequirements(guildId, reqs),
    onSuccess: () => {
      setReqDraft(null);
      setMsg({ ok: true, text: 'Требования сохранены, бот подхватит за ~10 минут' });
      queryClient.invalidateQueries({ queryKey: ['requirements', guildId] });
    },
    onError: (e: any) => setMsg({ ok: false, text: e.response?.data?.error || 'Ошибка' }),
  });

  const setReq = (kind: 'main' | 'alt', from: number, to: number, field: string, val: number | boolean) => {
    const list = [...(reqs[kind] || [])];
    const i = list.findIndex((r: any) => r.rank_from === from && r.rank_to === to);
    if (i >= 0) list[i] = { ...list[i], [field]: val };
    else list.push({ rank_from: from, rank_to: to, family_contracts: 0, tuning_contracts: 0, [field]: val });
    setReqDraft({ ...reqs, [kind]: list });
  };
  const getReq = (kind: 'main' | 'alt', from: number, to: number, field: string) =>
    (reqs[kind] || []).find((r: any) => r.rank_from === from && r.rank_to === to)?.[field] ?? '';

  // «Только администратор» — ранг не начисляется за контракты, роль ставится в Discord.
  const setAdminOnly = (from: number, to: number, value: boolean) => {
    const update = (kind: 'main' | 'alt') => {
      const list = [...(reqs[kind] || [])];
      const i = list.findIndex((r: any) => r.rank_from === from && r.rank_to === to);
      const base = i >= 0 ? list[i] : { rank_from: from, rank_to: to, family_contracts: 0, tuning_contracts: 0 };
      const next = { ...base, admin_only: value ? 1 : 0 };
      if (value) {
        next.family_contracts = 0;
        next.tuning_contracts = 0;
      }
      if (i >= 0) list[i] = next; else list.push(next);
      return list;
    };
    setReqDraft({ ...reqs, main: update('main'), alt: update('alt') });
  };

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold flex items-center gap-2">
        <TrendingUp size={28} /> Ранги и повышения
      </h1>
      <p className="text-gray-600 dark:text-gray-400">
        Основная система повышения — только семейные контракты: дары моря, металлургия-сдача, товары,
        ателье. Альтернативная — семейных поменьше плюс личные (тюнинг и курьер еды). Активация,
        агитации и добыча не засчитываются.
      </p>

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

      <div className="card">
        <h2 className="text-xl font-bold mb-3">Лестница рангов</h2>
        <div className="space-y-2">
          {ranks.map((r: any, i: number) => (
            <div key={r.id} className="flex items-center gap-3 p-3 bg-gray-50 dark:bg-dark-700 rounded-lg">
              <span className="font-bold text-gray-400 w-6">{i + 1}</span>
              {canEdit ? (
                <input
                  key={`${r.id}-${r.name}`}
                  defaultValue={r.name}
                  aria-label={`Название ранга ${r.name}`}
                  className="input flex-1 font-semibold"
                  onBlur={(e) => {
                    const nextName = e.target.value.trim();
                    if (nextName && nextName !== r.name) rename.mutate({ id: r.id, name: nextName });
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                  }}
                />
              ) : (
                <p className="font-semibold flex-1">{r.name}</p>
              )}
              {canEdit ? (
                <select
                  value={r.role_id || ''}
                  onChange={(e) => bind.mutate({ id: r.id, role_id: e.target.value })}
                  className="input max-w-[220px]"
                >
                  <option value="">— роль не привязана —</option>
                  {roles.map((ro: any) => (
                    <option key={ro.id} value={ro.id}>{ro.name}</option>
                  ))}
                </select>
              ) : (
                <span className="text-sm text-gray-500">{r.role_id ? 'привязан' : 'без роли'}</span>
              )}
              {isOwner && (
                <button onClick={() => { if (confirm(`Удалить ранг ${r.name}?`)) remove.mutate(r.id); }} className="btn btn-secondary px-3" title="Удалить">
                  <Trash2 size={16} />
                </button>
              )}
            </div>
          ))}
          {ranks.length === 0 && <p className="text-gray-500">Рангов нет — создай первый.</p>}
        </div>
        {canEdit && (
          <div className="flex gap-2 mt-3">
            <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Название нового ранга" className="input flex-1" />
            <button onClick={() => create.mutate()} disabled={!newName.trim()} className="btn btn-primary flex items-center gap-2 disabled:opacity-40">
              <Plus size={16} /> Добавить
            </button>
          </div>
        )}
      </div>

      <div className="card">
        <h2 className="text-xl font-bold mb-1">Что нужно для следующего ранга</h2>
        <p className="text-sm text-gray-500 mb-3">
          Основная — только семейные. Альтернативная — семейных поменьше и личные контракты.
        </p>
        <div className="space-y-3">
          {ranks.slice(0, -1).map((r: any, i: number) => {
            const next = ranks[i + 1];
            return (
              <div key={r.id} className="p-3 bg-gray-50 dark:bg-dark-700 rounded-lg space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="font-semibold">{r.name} → {next.name}</p>
                  <label className="flex items-center gap-2 text-sm text-blue-700 dark:text-blue-300">
                    <input
                      type="checkbox"
                      checked={!!getReq('main', r.id, next.id, 'admin_only') || !!getReq('alt', r.id, next.id, 'admin_only')}
                      disabled={!canEdit}
                      onChange={(e) => setAdminOnly(r.id, next.id, e.target.checked)}
                    />
                    Только администратор (роль в Discord)
                  </label>
                </div>
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <p className="text-sm font-medium text-green-700 dark:text-green-300">Основная система</p>
                    <label className="flex items-center justify-between gap-2 text-sm">
                      <span>Семейные: дары моря, сдача, товары, ателье</span>
                      <input
                        type="number" min="0"
                        value={getReq('main', r.id, next.id, 'family_contracts')}
                        disabled={!canEdit}
                        onChange={(e) => setReq('main', r.id, next.id, 'family_contracts', Number(e.target.value) || 0)}
                        className="input w-20"
                      />
                    </label>
                  </div>
                  <div className="space-y-2">
                    <p className="text-sm font-medium text-blue-700 dark:text-blue-300">Альтернативная система</p>
                    <label className="flex items-center justify-between gap-2 text-sm">
                      <span>Семейные (меньше)</span>
                      <input
                        type="number" min="0"
                        value={getReq('alt', r.id, next.id, 'family_contracts')}
                        disabled={!canEdit}
                        onChange={(e) => setReq('alt', r.id, next.id, 'family_contracts', Number(e.target.value) || 0)}
                        className="input w-20"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-2 text-sm">
                      <span>Личные: тюнинг, курьер еды</span>
                      <input
                        type="number" min="0"
                        value={getReq('alt', r.id, next.id, 'tuning_contracts')}
                        disabled={!canEdit}
                        onChange={(e) => setReq('alt', r.id, next.id, 'tuning_contracts', Number(e.target.value) || 0)}
                        className="input w-20"
                      />
                    </label>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        {canEdit && ranks.length > 1 && (
          <button onClick={() => saveReq.mutate()} disabled={saveReq.isPending || reqDraft === null} className="btn btn-primary mt-3 flex items-center gap-2 disabled:opacity-40">
            <Save size={16} /> Сохранить требования
          </button>
        )}
      </div>
    </div>
  );
}
