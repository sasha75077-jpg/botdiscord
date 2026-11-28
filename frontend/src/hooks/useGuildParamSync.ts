import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import { authApi } from '@/lib/api';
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
  const { user, login } = useAuthStore();
  const { guildId: paramGuildId } = useParams<{ guildId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!paramGuildId || !user?.guild_id || paramGuildId === user.guild_id) return;
    if (user.role === 'owner') return;

    let cancelled = false;
    (async () => {
      try {
        const { data } = await authApi.switchGuild(paramGuildId);
        localStorage.setItem('access_token', data.access_token);
        localStorage.setItem('refresh_token', data.refresh_token);
        const me = await authApi.getCurrentUser();
        if (cancelled) return;
        login(data.access_token, data.refresh_token, me.data);
        // Дать React перерендериться с новым store ДО refetch — иначе
        // инвалидация дёргает активные запросы со старым guild_id → 403.
        await new Promise((resolve) => setTimeout(resolve, 60));
        if (cancelled) return;
        // Инвалидируем ТОЛЬКО кэш новой гильдии. Общий invalidateQueries()
        // перезапрашивал и ключи старой гильдии (уже не активные, но с
        //razil-tonenым Authorization) и давал пачку 403 в консоли.
        await queryClient.invalidateQueries({
          predicate: (query) => JSON.stringify(query.queryKey).includes(paramGuildId),
        });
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
