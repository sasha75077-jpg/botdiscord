import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAuthStore } from '@/store/authStore';
import ApplicationForm from '@/components/ApplicationForm';
import { applicationsApi, authApi, asArray } from '@/lib/api';
import { Users, Server, Hash } from 'lucide-react';
import { href } from '@/lib/nav';

interface AvailableGuild {
  id: string;
  name: string;
  icon_url: string | null;
  channels: Array<{ id: string; name: string }>;
  family_channel_ids: string[];
}

export default function NewApplicationPage({ embedded = false }: { embedded?: boolean }) {
  const { user, login } = useAuthStore();
  const { guildId: paramGuildId } = useParams<{ guildId: string }>();
  const [selectedGuildId, setSelectedGuildId] = useState(paramGuildId ?? user?.guild_id ?? '');
  const [selectedChannelId, setSelectedChannelId] = useState('');
  const [switching, setSwitching] = useState(false);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['my-available-guilds'],
    queryFn: async () => (await applicationsApi.availableGuilds()).data,
    staleTime: 60_000,
    retry: 1,
  });

  const guilds: AvailableGuild[] = asArray(data?.guilds);

  useEffect(() => {
    if (!guilds.length) return;
    if (!guilds.some((g) => g.id === selectedGuildId)) {
      setSelectedGuildId(guilds[0].id);
    }
  }, [guilds, selectedGuildId]);

  const guild = guilds.find((g) => g.id === selectedGuildId) || null;

  useEffect(() => {
    if (!guild) return;
    const preferred = guild.family_channel_ids.find((id) => guild.channels.some((c) => c.id === id));
    const next = preferred || guild.channels[0]?.id || '';
    if (next !== selectedChannelId) setSelectedChannelId(next);
  }, [guild, selectedChannelId]);

  const chooseGuild = async (g: AvailableGuild) => {
    setSelectedGuildId(g.id);
    if (g.id === user?.guild_id) return;
    // Сессия привязана к серверу: переключаем её, иначе API отклонит подачу.
    setSwitching(true);
    try {
      const { data: tokens } = await authApi.switchGuild(g.id);
      localStorage.setItem('access_token', tokens.access_token);
      localStorage.setItem('refresh_token', tokens.refresh_token);
      const me = await authApi.getCurrentUser();
      login(tokens.access_token, tokens.refresh_token, me.data);
    } catch (err) {
      console.error('Guild switch error:', err);
    } finally {
      setSwitching(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 bg-purple-100 dark:bg-purple-900/30 rounded-lg flex items-center justify-center">
            <Users className="text-purple-600 dark:text-purple-400" size={24} />
          </div>
          <div>
            <h1 className="text-3xl font-bold">Заявка на вступление</h1>
            <p className="text-gray-600 dark:text-gray-400">
              Выбери сервер и канал — заявка уйдёт туда, где бот принимает вступление
            </p>
          </div>
        </div>
      </div>

      {isLoading ? (
        <p className="text-gray-500">Ищу серверы, где ты есть...</p>
      ) : error ? (
        <div className="card p-6 text-center">
          <p className="text-red-600 dark:text-red-400 font-medium">
            Не удалось загрузить список серверов
          </p>
          <p className="text-sm text-gray-500 mt-1">
            {(error as any)?.response?.data?.error || 'Попробуй ещё раз через минуту.'}
          </p>
          <button onClick={() => refetch()} className="btn btn-secondary mt-3">Повторить</button>
        </div>
      ) : guilds.length === 0 ? (
        <div className="card p-6 text-center text-gray-500">
          Ты не состоишь ни на одном сервере, где есть бот. Вступи на сервер семьи и попробуй снова.
        </div>
      ) : (
        <>
          <div className="card space-y-4">
            <div>
              <p className="font-semibold flex items-center gap-2 mb-2">
                <Server size={18} /> Сервер
              </p>
              <div className="flex flex-wrap gap-2">
                {guilds.map((g) => (
                  <button
                    key={g.id}
                    onClick={() => chooseGuild(g)}
                    disabled={switching}
                    className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-sm disabled:opacity-50 ${
                      g.id === selectedGuildId
                        ? 'border-primary-500 bg-primary-50 dark:bg-primary-900/20 text-primary-700 dark:text-primary-300'
                        : 'border-gray-200 dark:border-dark-700 hover:bg-gray-50 dark:hover:bg-dark-700'
                    }`}
                  >
                    {g.icon_url ? (
                      <img src={g.icon_url} alt="" className="w-6 h-6 rounded-full" />
                    ) : (
                      <span className="w-6 h-6 rounded-full bg-gray-200 dark:bg-dark-600 flex items-center justify-center text-xs">
                        {g.name[0]}
                      </span>
                    )}
                    {g.name}
                  </button>
                ))}
              </div>
            </div>

            {guild && guild.channels.length > 0 && (
              <div>
                <p className="font-semibold flex items-center gap-2 mb-2">
                  <Hash size={18} /> Канал для заявки
                </p>
                <select
                  value={selectedChannelId}
                  onChange={(e) => setSelectedChannelId(e.target.value)}
                  className="input max-w-md"
                >
                  {guild.channels.map((ch) => (
                    <option key={ch.id} value={ch.id}>
                      #{ch.name}{guild.family_channel_ids.includes(ch.id) ? ' — панель семьи' : ''}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-gray-500 mt-2">
                  Если панель вступления уже стоит в канале, он выбран автоматически.
                </p>
              </div>
            )}
          </div>

          {switching ? (
            <div className="card p-6 text-center text-gray-500">Меняю сервер...</div>
          ) : selectedGuildId ? (
            <div className="card">
              <ApplicationForm
                guildId={selectedGuildId}
                channelId={selectedChannelId || undefined}
                onSuccess={() => {
                  if (embedded) return;
                  const back = paramGuildId ? `/guilds/${paramGuildId}/applications` : '/applications';
                  setTimeout(() => { window.location.href = href(back); }, 2000);
                }}
              />
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
