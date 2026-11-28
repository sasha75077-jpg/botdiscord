import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { presenceApi, guildsApi, asArray } from '@/lib/api';
import { useAuthStore } from '@/store/authStore';
import { useGuildParamSync } from '@/hooks/useGuildParamSync';
import { Radio, Search, RefreshCw } from 'lucide-react';

const ROLE_LABELS: Record<string, string> = {
  admin: 'админ',
  recruiter: 'рекрутер',
  user: 'пользователь',
  owner: 'владелец',
  bot: 'бот',
};

function seenDate(value: string): Date {
  return new Date(String(value || '').replace(' ', 'T') + 'Z');
}

function seenLabel(value: string): string {
  const d = seenDate(value);
  if (Number.isNaN(d.getTime())) return '—';
  const minutes = Math.max(0, Math.round((Date.now() - d.getTime()) / 60000));
  if (minutes < 1) return 'только что';
  if (minutes < 60) return `${minutes} мин назад`;
  return d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

export default function OnlineUsersPage() {
  const { guildId: paramGuildId } = useParams<{ guildId: string }>();
  const { user } = useAuthStore();
  useGuildParamSync();
  const guildId = paramGuildId ?? user?.guild_id;
  const [q, setQ] = useState('');

  const { data: guild } = useQuery({
    queryKey: ['guild', guildId],
    queryFn: async () => (await guildsApi.get(guildId!)).data,
    enabled: !!guildId,
  });
  const { data, isFetching, dataUpdatedAt } = useQuery({
    queryKey: ['presence', guildId],
    queryFn: async () => (await presenceApi.list(guildId!)).data,
    enabled: !!guildId,
    refetchInterval: 30_000,
  });

  if (!guildId) {
    return <p className="text-gray-500">Выбери сервер в шапке.</p>;
  }

  const all: any[] = asArray(data?.users);
  const query = q.trim().toLowerCase();
  const filtered = all.filter((u) =>
    !query ||
    (u.person?.username || '').toLowerCase().includes(query) ||
    (u.discord_username || '').toLowerCase().includes(query) ||
    (u.discord_id || '').toLowerCase().includes(query) ||
    (u.static || '').toLowerCase().includes(query)
  );
  const online = filtered.filter((u) => u.online);
  const recently = filtered.filter((u) => !u.online);

  const card = (u: any) => {
    const name = u.person?.username || u.discord_username || (u.discord_id === 'owner' ? 'Владелец панели' : u.discord_id);
    return (
      <div
        key={u.discord_id}
        className="card flex items-center gap-4 py-3 hover:shadow-lg transition-shadow"
      >
        {u.person?.avatar ? (
          <img src={u.person.avatar} alt="" className="w-10 h-10 rounded-full flex-shrink-0" />
        ) : (
          <div className="w-10 h-10 rounded-full bg-primary-100 dark:bg-primary-900/30 flex items-center justify-center text-primary-600 dark:text-primary-400 font-bold flex-shrink-0">
            {(name || '?').slice(0, 1).toUpperCase()}
          </div>
        )}
        <div className="flex-1 min-w-0">
          <p className="font-semibold truncate flex items-center gap-2">
            <span className={`w-2 h-2 rounded-full flex-shrink-0 ${u.online ? 'bg-green-500' : 'bg-gray-400'}`} />
            {name}
          </p>
          <p className="text-xs text-gray-500 truncate">
            {u.discord_id} {u.static ? `• static ${u.static}` : ''}
          </p>
        </div>
        <div className="text-right flex-shrink-0">
          <p className="text-xs text-gray-500">
            {ROLE_LABELS[u.last_role] || u.last_role || '—'}
          </p>
          <p className="text-xs text-gray-500">{seenLabel(u.last_seen)}</p>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h1 className="text-3xl font-bold flex items-center gap-2">
          <Radio size={28} /> В сети — {guild?.guild_name || guildId}
        </h1>
        <span className="text-sm text-gray-500 flex items-center gap-2">
          <RefreshCw size={14} className={isFetching ? 'animate-spin' : ''} />
          {dataUpdatedAt ? `обновлено ${new Date(dataUpdatedAt).toLocaleTimeString('ru-RU')}` : 'загрузка...'}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="card">
          <p className="text-sm text-gray-500">Сейчас в сети</p>
          <p className="text-2xl font-bold text-green-600 dark:text-green-400">{Number(data?.online_count || 0)}</p>
        </div>
        <div className="card">
          <p className="text-sm text-gray-500">Отмечались за всё время</p>
          <p className="text-2xl font-bold">{all.length}</p>
        </div>
        <div className="card">
          <p className="text-sm text-gray-500">Считается онлайн</p>
          <p className="text-2xl font-bold">{Number(data?.online_seconds || 120)} сек</p>
        </div>
      </div>

      <p className="text-sm text-gray-600 dark:text-gray-400">
        Статус обновляется heartbeat-ом открытой страницы панели: пользователь онлайн, пока вкладка открыта
        и браузер отправлял пинг за последние 2 минуты.
      </p>

      <div className="relative max-w-md">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Имя, Discord ID или статик"
          className="input w-full pl-9"
        />
      </div>

      <div>
        <h2 className="text-xl font-bold mb-3 flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-green-500" /> Сейчас в сети ({online.length})
        </h2>
        <div className="space-y-2">{online.map(card)}</div>
        {online.length === 0 && <p className="text-gray-500 text-sm">Никого нет в сети.</p>}
      </div>

      <div>
        <h2 className="text-xl font-bold mb-3 flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-gray-400" /> Недавно были ({recently.length})
        </h2>
        <div className="space-y-2">{recently.map(card)}</div>
        {recently.length === 0 && <p className="text-gray-500 text-sm">Никого нет.</p>}
      </div>
    </div>
  );
}
