import { useState } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { contractsApi } from '@/lib/api';
import { contractScreenshots } from '@/lib/contracts';
import { useAuthStore } from '@/store/authStore';
import { ArrowLeft, CheckCircle, XCircle, Hand, Trash2 } from 'lucide-react';

export default function ContractDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const contractId = Number(id);
  const { user } = useAuthStore();
  const queryClient = useQueryClient();
  const guildId = user?.guild_id || '';
  const isOwner = user?.role === 'owner';
  const isAdmin = isOwner || user?.role === 'admin';
  const isStaff = isAdmin || user?.role === 'recruiter';
  const [notes, setNotes] = useState('');
  const [deleteReason, setDeleteReason] = useState('');
  const [msg, setMsg] = useState('');

  const { data: ct, isLoading } = useQuery({
    queryKey: ['contract', guildId, contractId],
    queryFn: async () => (await contractsApi.get(guildId, contractId)).data,
    enabled: !!guildId && !!contractId,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: 5000,
  });

  const { data: claimAccess } = useQuery({
    queryKey: ['contract-claim-access', guildId],
    queryFn: async () => (await contractsApi.claimAccess(guildId)).data,
    enabled: !!guildId,
    staleTime: 30000,
    refetchOnWindowFocus: true,
  });

  const { data: manageAccess } = useQuery({
    queryKey: ['contract-manage-access', guildId],
    queryFn: async () => (await contractsApi.manageAccess(guildId)).data,
    enabled: !!guildId,
    staleTime: 30000,
    refetchOnWindowFocus: true,
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['contract', guildId, contractId] });
    queryClient.invalidateQueries({ queryKey: ['contracts', guildId] });
  };

  const decide = useMutation({
    mutationFn: (status: string) =>
      contractsApi.update(guildId, contractId, { status, admin_notes: notes || undefined }),
    onSuccess: invalidate,
    onError: (e: any) => setMsg(e.response?.data?.error || 'Ошибка'),
  });
  const claim = useMutation({
    mutationFn: () => contractsApi.claim(guildId, contractId),
    onSuccess: invalidate,
    onError: (e: any) => setMsg(e.response?.data?.error || 'Ошибка'),
  });
  const remove = useMutation({
    mutationFn: (reason: string) => contractsApi.delete(guildId, contractId, reason),
    onSuccess: () => navigate('/contracts'),
    onError: (e: any) => setMsg(e.response?.data?.error || 'Ошибка удаления'),
  });

  if (isLoading) return <p className="text-gray-500">Загрузка...</p>;
  if (!ct) return <p className="text-gray-500">Контракт не найден.</p>;

  let details: Record<string, any> = {};
  try {
    Object.assign(details, JSON.parse(ct.details || '{}'));
  } catch { /* ignore */ }

  const screenshots = contractScreenshots(ct);
  const isTaker = !!ct.claimed_by && ct.claimed_by === user?.discord_id;
  const canTake = isStaff && claimAccess?.allowed !== false;
  const canDecide = isAdmin && ct.status === 'pending' && !!ct.claimed_by && (isTaker || isOwner);
  const canRetake = isOwner && ct.status === 'pending' && !!ct.claimed_by && !isTaker;
  // Удаление — отдельная функция и отдельная роль, не зависящая от принятия/отклонения.
  const canDelete = isOwner || !!manageAccess?.allowed;
  const doDelete = () => {
    const reason = deleteReason.trim();
    if (!reason) {
      setMsg('Укажите причину удаления');
      return;
    }
    if (confirm(`Удалить контракт #${ct.id}? Причина: ${reason}`)) remove.mutate(reason);
  };

  return (
    <div className="space-y-6">
      <Link to="/contracts" className="btn btn-secondary inline-flex items-center gap-2">
        <ArrowLeft size={18} /> Все контракты
      </Link>
      {canDelete && (
        <div className="card border-red-200 dark:border-red-900/50">
          <h2 className="font-bold mb-1 flex items-center gap-2 text-red-600 dark:text-red-400">
            <Trash2 size={18} /> Удаление контракта
          </h2>
          <p className="text-sm text-gray-500 mb-2">
            Отдельная функция: доступна только роли «Управление премиями и контрактами» (и владельцу).
            Причина обязательна и попадёт в журнал сайта и Discord.
          </p>
          <div className="flex flex-wrap gap-2">
            <input
              value={deleteReason}
              onChange={(e) => { setDeleteReason(e.target.value); setMsg(''); }}
              placeholder="Причина удаления"
              className="input flex-1 min-w-[240px]"
            />
            <button
              onClick={doDelete}
              disabled={remove.isPending || !deleteReason.trim()}
              className="btn btn-secondary inline-flex items-center gap-2 text-red-600 dark:text-red-400 disabled:opacity-40"
            >
              <Trash2 size={18} /> {remove.isPending ? 'Удаление...' : 'Удалить'}
            </button>
          </div>
        </div>
      )}

      {msg && <div className="p-3 bg-red-50 border border-red-300 text-red-800 rounded-lg">{msg}</div>}

      <div className="card">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
          <h1 className="text-2xl font-bold">#{ct.id} • {ct.contract_type}</h1>
          <span className="px-3 py-1 rounded-full text-xs font-medium bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-300">
            {ct.status}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm mb-4">
          <p><span className="text-gray-500">Отправитель:</span> <span className="font-mono">{ct.nickname || ct.discord_id}</span></p>
          <p><span className="text-gray-500">Дата:</span> {ct.created_at}</p>
          {ct.price ? <p><span className="text-gray-500">Сумма:</span> {ct.price}</p> : null}
          {ct.claimed_by ? (
            <p>
              <span className="text-gray-500">Взял:</span>{' '}
              <span className="font-medium">{ct.claimed_by_username || ct.claimed_by}</span>{' '}
              <span className="text-gray-400 font-mono text-xs">({ct.claimed_by})</span>
              {ct.claimed_at ? ` • ${ct.claimed_at}` : ''}
            </p>
          ) : null}
          {ct.admin_notes ? <p><span className="text-gray-500">Заметка:</span> {ct.admin_notes}</p> : null}
        </div>

        {Object.entries(details).filter(([k]) => !['attachments', 'upload', 'images'].includes(k)).length > 0 && (
          <div className="space-y-2 mb-4">
            {Object.entries(details)
              .filter(([k]) => !['attachments', 'upload', 'images'].includes(k))
              .map(([k, v]) => (
                <div key={k} className="p-3 bg-gray-50 dark:bg-dark-700 rounded-lg text-sm">
                  <span className="text-gray-500">{k}: </span>
                  <span>{Array.isArray(v) ? v.join(', ') : typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v)}</span>
                </div>
              ))}
          </div>
        )}

        {screenshots.length > 0 && (
          <div className="mb-4">
            <p className="text-sm font-medium mb-2">📎 Скриншоты ({screenshots.length})</p>
            <div className="flex flex-wrap gap-3">
              {screenshots.map((url, i) => (
                <a key={url} href={url} target="_blank" rel="noopener noreferrer" className="block">
                  <img
                    src={url}
                    alt={`Скриншот ${i + 1}`}
                    className="h-32 w-32 object-cover rounded-lg border border-gray-300 dark:border-dark-600 hover:opacity-80"
                  />
                  <span className="block text-xs text-gray-500 mt-1">Скриншот {i + 1}</span>
                </a>
              ))}
            </div>
          </div>
        )}

        {ct.status === 'pending' && (canTake && !ct.claimed_by || canRetake) && (
          <div className="mt-4">
            <button onClick={() => claim.mutate()} disabled={claim.isPending} className="btn btn-primary flex items-center gap-2">
              <Hand size={18} /> {ct.claimed_by ? 'Перехватить (овнер)' : 'Взять'}
            </button>
            {ct.claimed_by && (
              <span className="ml-3 text-sm text-gray-500">
                Сейчас у {ct.claimed_by_username || ct.claimed_by}
              </span>
            )}
          </div>
        )}
        {ct.status === 'pending' && !canTake && !canRetake && !isTaker && (
          <p className="mt-4 text-sm text-gray-500">
            Брать контракты может только роль, выбранная на странице «Роли».
          </p>
        )}

        {canDecide && (
          <div className="flex flex-wrap gap-2 mt-4">
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Заметка (необязательно)"
              className="input flex-1 min-w-[200px]"
            />
            <button onClick={() => decide.mutate('approved')} disabled={decide.isPending} className="btn btn-primary flex items-center gap-2">
              <CheckCircle size={18} /> Принять
            </button>
            <button onClick={() => decide.mutate('rejected')} disabled={decide.isPending} className="btn btn-secondary flex items-center gap-2">
              <XCircle size={18} /> Отклонить
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
