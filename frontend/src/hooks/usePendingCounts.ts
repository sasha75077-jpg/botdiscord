import { useQuery } from '@tanstack/react-query';
import { applicationsApi, asArray, bonusApi, contractsApi, promotionsApi } from '@/lib/api';

export interface PendingCounts {
  contracts: number;
  bonus: number;
  applications: number;
  promotions: number;
  total: number;
}

const EMPTY: PendingCounts = {
  contracts: 0,
  bonus: 0,
  applications: 0,
  promotions: 0,
  total: 0,
};

/**
 * Количество ожидающих рассмотрения записей для бейджей в сайдбаре.
 * Запросы независимы: если один раздел недоступен, остальные счётчики
 * всё равно показываются.
 */
export function usePendingCounts(guildId?: string) {
  const query = useQuery({
    queryKey: ['sidebar-pending-counts', guildId],
    enabled: !!guildId,
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    queryFn: async (): Promise<PendingCounts> => {
      const [contracts, bonus, applications, promotions] = await Promise.allSettled([
        contractsApi.stats(guildId!),
        bonusApi.list(guildId!, { status: 'pending' }),
        applicationsApi.list(guildId!, 'pending'),
        promotionsApi.list(guildId!, { status: 'pending' }),
      ]);

      const contractRows =
        contracts.status === 'fulfilled' ? asArray(contracts.value.data) : [];
      const contractPending = contractRows.find(
        (row: any) => String(row?.status || '').toLowerCase() === 'pending',
      );
      const contractCount = Number(contractPending?.count || 0);

      const bonusCount =
        bonus.status === 'fulfilled' ? asArray(bonus.value.data).length : 0;
      const applicationCount =
        applications.status === 'fulfilled'
          ? asArray(applications.value.data?.applications).length
          : 0;
      const promotionCount =
        promotions.status === 'fulfilled'
          ? asArray(promotions.value.data?.reports).length
          : 0;

      return {
        contracts: contractCount,
        bonus: bonusCount,
        applications: applicationCount,
        promotions: promotionCount,
        total: contractCount + bonusCount + applicationCount + promotionCount,
      };
    },
  });

  return query.data ?? EMPTY;
}
