import { useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useGuildSwitch } from '@/hooks/useGuildSwitch';
import { useAuthStore } from '@/store/authStore';

/**
 * Глубокая ссылка /guilds/<id>/* при активной сессии на другом сервере.
 *
 * Все гильдовые эндпоинты привязаны к гильдии из JWT, поэтому при
 * расхождении с URL запросы вернут 403 (refresh не помогает — он выдаёт
 * токен с тем же guild_id). Здесь URL превращается в запрос на
 * переключение сессии:
 *   - совпадает — ничего не происходит;
 *   - не совпадает — /auth/switch, затем перезапрос данных;
 *   - нет доступа — редирект на свою главную.
 *
 * Owner не переключается: его токен читает любые серверы (guild_id в
 * токене нет, поэтому условие ниже и так его пропускает).
 */
export function useGuildParamSync() {
  const { user } = useAuthStore();
  const { guildId: paramGuildId } = useParams<{ guildId: string }>();
  const navigate = useNavigate();
  const switchGuild = useGuildSwitch();

  useEffect(() => {
    if (!paramGuildId || !user?.guild_id || paramGuildId === user.guild_id) return;
    if (user.role === 'owner') return;

    let cancelled = false;
    (async () => {
      try {
        await switchGuild(paramGuildId);
      } catch {
        // Нет доступа к серверу из ссылки — уходим на свою главную.
        if (!cancelled) navigate('/', { replace: true });
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paramGuildId, user?.guild_id, user?.role]);
}
