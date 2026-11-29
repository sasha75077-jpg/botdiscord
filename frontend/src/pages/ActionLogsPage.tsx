import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { guildsApi, asArray } from '@/lib/api';
import { useAuthStore } from '@/store/authStore';
import { useGuildParamSync } from '@/hooks/useGuildParamSync';
import { ScrollText, Save, CheckCircle, AlertTriangle } from 'lucide-react';

const ACTION_LABELS: Record<string, string> = {
  bonus_approve: '✅ Премия принята',
  bonus_reject: '❌ Премия отклонена',
  contract_approve: '✅ Контракт принят',
  contract_reject: '❌ Контракт отклонён',
  contract_delete: '🗑️ Контракт удалён',
  promotion_submit: '📈 Отчёт на повышение подан',
  promotion_claim: '🙋 Отчёт на повышение взят',
  promotion_approve: '✅ Повышение одобрено',
  promotion_reject: '❌ Повышение отклонено',
};

const CHANNEL_FIELDS = [
  { key: 'contract_action_log_channel_id', label: 'Принятие/отклонение контрактов' },
  { key: 'bonus_action_log_channel_id', label: 'Принятие/отклонение премий' },
  { key: 'contract_delete_log_channel_id', label: 'Удаление контрактов' },
  { key: 'promotion_action_log_channel_id', label: 'Повышения (заявки и решения)' },
];

export default function ActionLogsPage() {
  const { guildId: paramGuildId } = useParams<{ guildId: string }>();
  const { user } = useAuthStore();
  const queryClient = useQueryClient();
  useGuildParamSync();
  const guildId = paramGuildId ?? user?.guild_id;
  const isOwner = user?.role === 'owner';

  const [channels, setChannels] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const { data: guild } = useQuery({
    queryKey: ['guild', guildId],
    queryFn: async () => (await guildsApi.get(guildId!)).data,
    enabled: !!guildId,
  });
  const { data: settings } = useQuery({
    queryKey: ['guild-settings', guildId],
    queryFn: async () => (await guildsApi.getSettings(guildId!)).data,
    enabled: !!guildId,
  });
  const { data: channelsData } = useQuery({
    queryKey: ['discord-channels', guildId],
    queryFn: async () => (await guildsApi.discordChannels(guildId!)).data,
    enabled: !!guildId,
  });
  const { data: actionLogs } = useQuery({
    queryKey: ['action-logs', guildId],
    queryFn: async () => (await guildsApi.actionLogs(guildId!, 200)).data,
    enabled: !!guildId,
  });

  useEffect(() => {
    const s = settings?.settings || {};
    setChannels(Object.fromEntries(CHANNEL_FIELDS.map((f) => [f.key, String(s[f.key] || '')])));
  }, [settings]);

  const saveChannels = useMutation({
    mutationFn: async () => {
      await guildsApi.updateSettings(guildId!, channels);
    },
    onSuccess: () => {
      setMsg({ ok: true, text: 'Каналы сохранены, логи пойдут в выбранные каналы' });
      queryClient.invalidateQueries({ queryKey: ['guild-settings', guildId] });
    },
    onError: (e: any) => setMsg({ ok: false, text: e.response?.data?.error || 'Ошибка сохранения' }),
  });

  if (!guildId) {
    return <p className="text-gray-500">Выбери сервер в шапке.</p>;
  }

  const discordChannels: any[] = asArray(channelsData?.channels || channelsData);
  const logs: any[] = asArray(actionLogs?.logs).filter((l) => !filter || l.action === filter);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold flex items-center gap-2">
          <ScrollText size={28} /> Журнал действий — {guild?.guild_name || guildId}
        </h1>
        <p className="text-gray-600 dark:text-gray-400">
          Решения по контрактам, премиям и повышениям, а также удаление контрактов.
        </p>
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

      <div className="card">
        <h2 className="text-xl font-bold mb-1">
          Каналы логов в Discord {isOwner ? '' : '(только овнер)'}
        </h2>
        <p className="text-sm text-gray-500 mb-3">
          Каждое событие уходит в свой канал. Если канал не выбран — используется старый общий канал.
        </p>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {CHANNEL_FIELDS.map((f) => (
            <label key={f.key} className="block text-sm font-medium">
              {f.label}
              <select
                value={channels[f.key] || ''}
                onChange={(e) => setChannels((prev) => ({ ...prev, [f.key]: e.target.value }))}
                disabled={!isOwner}
                className="input w-full mt-1"
              >
                <option value="">— не выбран —</option>
                {discordChannels.map((ch) => (
                  <option key={ch.id} value={ch.id}>#{ch.name || ch.id}</option>
                ))}
              </select>
            </label>
          ))}
        </div>
        {isOwner && (
          <button
            onClick={() => saveChannels.mutate()}
            disabled={saveChannels.isPending}
            className="btn btn-primary mt-4 flex items-center gap-2"
          >
            <Save size={16} /> {saveChannels.isPending ? 'Сохранение...' : 'Сохранить каналы'}
          </button>
        )}
      </div>

      <div className="card">
        <div className="flex items-center justify-between flex-wrap gap-3 mb-3">
          <h2 className="text-xl font-bold">Журнал действий</h2>
          <select value={filter} onChange={(e) => setFilter(e.target.value)} className="input w-auto">
            <option value="">Все события</option>
            {Object.entries(ACTION_LABELS).map(([key, label]) => (
              <option key={key} value={key}>{label}</option>
            ))}
          </select>
        </div>
        <div className="space-y-2 max-h-[32rem] overflow-y-auto">
          {logs.map((l) => (
            <div key={l.id} className="p-3 bg-gray-50 dark:bg-dark-700 rounded-lg text-sm">
              <p className="font-medium">{ACTION_LABELS[l.action] || l.action}</p>
              <p className="text-xs text-gray-500 mt-1">
                {l.entity_type} #{l.entity_id} • {l.created_at} • {l.actor_username || l.actor_discord_id || 'system'}
              </p>
              {l.reason && <p className="text-xs mt-1">Причина: {l.reason}</p>}
              {l.details && (
                <details className="mt-1">
                  <summary className="text-xs text-gray-500 cursor-pointer">Подробности</summary>
                  <pre className="text-xs mt-1 whitespace-pre-wrap break-all">
                    {typeof l.details === 'string' ? l.details : JSON.stringify(l.details, null, 2)}
                  </pre>
                </details>
              )}
            </div>
          ))}
          {logs.length === 0 && <p className="text-gray-500 text-sm">Действий пока нет.</p>}
        </div>
      </div>
    </div>
  );
}
