import { useQueryClient } from '@tanstack/react-query';
import { authApi } from '@/lib/api';
import { useAuthStore } from '@/store/authStore';

/**
 * Переключение сервера из шапки или глубокой ссылки.
 *
 * Гильдовые данные кэшируются в queryKey по guildId. Если после /auth/switch
 * оставить старый кэш, панель покажет данные предыдущего сервера, а часть
 * запросов уйдёт со старым guild_id и новым токеном → 403. Поэтому:
 *   1. отменяем текущие запросы до смены токена;
 *   2. меняем токен и пользователя в store;
 *   3. удаляем кэш СТАРОЙ гильдии;
 *   4. принудительно обновляем кэш НОВОЙ гильдии.
 */
export function useGuildSwitch() {
  const queryClient = useQueryClient();
  const login = useAuthStore((s) => s.login);

  return async (gid: string) => {
    const oldGid = useAuthStore.getState().user?.guild_id;
    if (!gid || gid === oldGid) return;

    await queryClient.cancelQueries();

    const { data } = await authApi.switchGuild(gid);
    localStorage.setItem('access_token', data.access_token);
    localStorage.setItem('refresh_token', data.refresh_token);
    const me = await authApi.getCurrentUser();

    // store обновляем только после того, как токен уже новый.
    login(data.access_token, data.refresh_token, me.data);

    if (oldGid) {
      await queryClient.removeQueries({
        predicate: ({ queryKey }) => queryKey.some((v) => v === oldGid),
      });
    }

    // Дать React перерендериться с новым store ДО инвалидации — иначе
    // активные запросы со старым guild_id дёргаются новым токеном.
    await new Promise((resolve) => setTimeout(resolve, 60));
    await queryClient.invalidateQueries({
      predicate: ({ queryKey }) => queryKey.some((v) => v === gid),
    });
  };
}
