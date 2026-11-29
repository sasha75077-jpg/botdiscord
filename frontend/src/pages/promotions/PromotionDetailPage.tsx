import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { promotionsApi, asArray } from '@/lib/api';
import { useAuthStore } from '@/store/authStore';
import { useGuildParamSync } from '@/hooks/useGuildParamSync';
import {
  ArrowLeft, ArrowRight, CheckCircle, XCircle, Hand, FileText, AlertTriangle,
} from 'lucide-react';

export default function PromotionDetailPage() {
  const { id, guildId: paramGuildId } = useParams<{ id: string; guildId: string }>();
  const reportId = Number(id);
  const { user } = useAuthStore();
  const queryClient = useQueryClient();
  useGuildParamSync();
  const guildId = paramGuildId ?? user?.guild_id ?? '';
  const isStaff = user?.role === 'owner' || user?.role === 'admin' || user?.role === 'recruiter';
  const isOwner = user?.role === 'owner';
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const { data: report, isLoading } = useQuery({
    queryKey: ['promotion', guildId, reportId],
    queryFn: async () => (await promotionsApi.get(guildId, reportId)).data,
    enabled: !!guildId && !!reportId,
    refetchInterval: 5000,
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['promotion', guildId, reportId] });
    queryClient.invalidateQueries({ queryKey: ['promotions', guildId] });
  };
  const claim = useMutation({
    mutationFn: () => promotionsApi.claim(guildId, reportId),
    onSuccess: invalidate,
    onError: (e: any) => setMsg({ ok: false, text: e.response?.data?.error || 'Ошибка' }),
  });
  const approve = useMutation({
    mutationFn: () => promotionsApi.approve(guildId, reportId),
    onSuccess: () => { setMsg({ ok: true, text: 'Повышение одобрено — бот применит ранг и роли.' }); invalidate(); },
    onError: (e: any) => setMsg({ ok: false, text: e.response?.data?.error || 'Ошибка' }),
  });
  const reject = useMutation({
    mutationFn: () => promotionsApi.reject(guildId, reportId, reason.trim()),
    onSuccess: () => { setMsg({ ok: true, text: 'Повышение отклонено.' }); setReason(''); invalidate(); },
    onError: (e: any) => setMsg({ ok: false, text: e.response?.data?.error || 'Ошибка' }),
  });

  if (isLoading) return <p className="text-gray-500">Загрузка...</p>;
  if (!report) return <p className="text-gray-500">Отчёт не найден.</p>;

  const credits: any[] = asArray(report.credits);
  const isTaker = report.taker?.id === user?.discord_id || report.taken_by === user?.discord_id;
  const canDecide = isStaff && report.status === 'pending' && (isOwner || isTaker);
  const canClaim = isStaff && report.status === 'pending' && !report.taken_by;
  const reportHref = (rid: number) =>
    paramGuildId ? `/guilds/${paramGuildId}/promotions/${rid}` : `/promotions/${rid}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to={paramGuildId ? `/guilds/${paramGuildId}/promotions` : '/promotions'}
          className="btn btn-secondary inline-flex items-center gap-2"
        >
          <ArrowLeft size={18} /> Все повышения
        </Link>
        <div className="flex gap-2">
          {report.prev_id && (
            <Link to={reportHref(Number(report.prev_id))} className="btn btn-secondary flex items-center gap-2">
              <ArrowLeft size={16} /> Предыдущий
            </Link>
          )}
          {report.next_id && (
            <Link to={reportHref(Number(report.next_id))} className="btn btn-secondary flex items-center gap-2">
              Следующий <ArrowRight size={16} />
            </Link>
          )}
        </div>
      </div>

      {msg && (
        <div className={`p-3 rounded-lg border flex items-center gap-2 ${
          msg.ok
            ? 'bg-green-50 border-green-300 text-green-800 dark:bg-green-900/20 dark:border-green-800 dark:text-green-200'
            : 'bg-red-50 border-red-300 text-red-800 dark:bg-red-900/20 dark:border-red-800 dark:text-red-200'
        }`}>
          {msg.ok ? <CheckCircle size={18} /> : <AlertTriangle size={18} />}
          {msg.text}
        </div>
      )}

      <div className="card">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h1 className="text-2xl font-bold">Отчёт #{report.id}</h1>
          <span className={`px-3 py-1 rounded-full text-xs font-medium ${
            report.status === 'approved'
              ? 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300'
              : report.status === 'rejected'
                ? 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300'
                : 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-300'
          }`}>
            {report.status}
          </span>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <div className="p-3 bg-gray-50 dark:bg-dark-700 rounded-lg">
            <p className="text-xs text-gray-500">Пользователь</p>
            <p className="font-semibold">{report.applicant?.username || report.discord_id}</p>
          </div>
          <div className="p-3 bg-gray-50 dark:bg-dark-700 rounded-lg">
            <p className="text-xs text-gray-500">Система</p>
            <p className="font-semibold">{report.system_type === 'alt' ? 'Альтернативная' : 'Основная'}</p>
          </div>
          <div className="p-3 bg-gray-50 dark:bg-dark-700 rounded-lg">
            <p className="text-xs text-gray-500">С ранга</p>
            <p className="font-semibold">{report.from_rank_name || '?'}</p>
          </div>
          <div className="p-3 bg-gray-50 dark:bg-dark-700 rounded-lg">
            <p className="text-xs text-gray-500">На ранг</p>
            <p className="font-semibold">{report.to_rank_name || '?'}</p>
          </div>
          <div className="p-3 bg-gray-50 dark:bg-dark-700 rounded-lg">
            <p className="text-xs text-gray-500">Семейных</p>
            <p className="font-semibold">{report.have_family} / {report.need_family}</p>
          </div>
          <div className="p-3 bg-gray-50 dark:bg-dark-700 rounded-lg">
            <p className="text-xs text-gray-500">Личных</p>
            <p className="font-semibold">{report.have_personal} / {report.need_personal}</p>
          </div>
        </div>
        {report.taker && (
          <p className="text-sm mt-3">Взял в работу: {report.taker.username || report.taker.id}</p>
        )}
        {report.reviewer && (
          <p className="text-sm mt-1">Решение принял: {report.reviewer.username || report.reviewer.id}</p>
        )}
        {report.reason && (
          <p className="text-sm mt-3 text-red-600 dark:text-red-400">Причина: {report.reason}</p>
        )}

        {isStaff && report.status === 'pending' && (
          <div className="mt-4 space-y-3 border-t border-gray-200 dark:border-dark-600 pt-4">
            {canClaim && (
              <button
                className="btn btn-secondary flex items-center gap-2"
                disabled={claim.isPending}
                onClick={() => claim.mutate()}
              >
                <Hand size={16} /> Взять в работу
              </button>
            )}
            {canDecide && (
              <>
                <button
                  className="btn btn-primary flex items-center gap-2"
                  disabled={approve.isPending}
                  onClick={() => approve.mutate()}
                >
                  <CheckCircle size={16} /> Одобрить
                </button>
                <div className="flex gap-2 items-center flex-wrap">
                  <input
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Причина отклонения"
                    className="input flex-1 min-w-[200px]"
                  />
                  <button
                    className="btn btn-secondary flex items-center gap-2 text-red-600 dark:text-red-400"
                    disabled={reject.isPending || !reason.trim()}
                    onClick={() => reject.mutate()}
                  >
                    <XCircle size={16} /> Отклонить
                  </button>
                </div>
              </>
            )}
            {!canDecide && !canClaim && (
              <p className="text-sm text-gray-500">Отчёт взят другим проверяющим — принять решение может он или владелец.</p>
            )}
          </div>
        )}
      </div>

      {!isStaff && (
      <div className="card">
        <h2 className="text-xl font-bold mb-3 flex items-center gap-2">
          <FileText size={20} /> Мои контракты, засчитанные в повышение
        </h2>
        {credits.length === 0 ? (
          <p className="text-gray-500">Список контрактов пуст.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-gray-500">
                <tr>
                  <th className="text-left p-2">Дата</th>
                  <th className="text-left p-2">Тип</th>
                  <th className="text-left p-2">Ветка</th>
                  <th className="text-left p-2">Сумма</th>
                  <th className="text-left p-2">Контракт</th>
                </tr>
              </thead>
              <tbody>
                {credits.map((cr) => (
                  <tr key={`${cr.contract_id}-${cr.day}-${cr.type}`} className="border-t border-gray-100 dark:border-dark-700">
                    <td className="p-2">{cr.day}</td>
                    <td className="p-2">{cr.type}</td>
                    <td className="p-2">{cr.kind === 'tuning' ? 'личный' : 'семейный'}</td>
                    <td className="p-2">{cr.price ?? 0}</td>
                    <td className="p-2">
                      {cr.contract_id
                        ? <Link className="text-primary-600 hover:underline" to={`/contracts/${cr.contract_id}`}>#{cr.contract_id}</Link>
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      )}
    </div>
  );
}
