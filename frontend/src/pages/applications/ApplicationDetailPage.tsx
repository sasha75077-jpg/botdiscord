import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { applicationsApi, guildsApi, asArray, KICK_LABELS } from '@/lib/api';
import { useAuthStore } from '@/store/authStore';
import { ArrowLeft, CheckCircle, XCircle, Hand, Send, Trash2 } from 'lucide-react';
import { DEFAULT_QUESTIONS, type Question } from '@/components/ApplicationForm';
import { useGuildParamSync } from '@/hooks/useGuildParamSync';

function Person({ p, label }: { p: any; label: string }) {
  if (!p?.id) return null;
  return (
    <div className="flex items-center gap-3">
      {p.avatar ? (
        <img src={p.avatar} alt="" className="w-10 h-10 rounded-full" />
      ) : (
        <div className="w-10 h-10 rounded-full bg-primary-100 dark:bg-primary-900/30 flex items-center justify-center font-bold text-primary-600">
          {(p.username || '?')[0]}
        </div>
      )}
      <div>
        <p className="text-xs text-gray-500">{label}</p>
        <p className="font-semibold">{p.username || p.id}</p>
      </div>
    </div>
  );
}

export default function ApplicationDetailPage() {
  const { id, guildId: paramGuildId } = useParams<{ id: string; guildId: string }>();
  const appId = Number(id);
  const { user } = useAuthStore();
  const queryClient = useQueryClient();
  useGuildParamSync();
  const guildId = paramGuildId ?? user?.guild_id ?? '';
  const guildBase = paramGuildId ? `/guilds/${paramGuildId}` : '';
  const isOwner = user?.role === 'owner';
  const isAdmin = isOwner || user?.role === 'admin';
  const isStaff = isAdmin || user?.role === 'recruiter';
  const [text, setText] = useState('');
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState('');

  const { data: app, isLoading } = useQuery({
    queryKey: ['application', guildId, appId],
    queryFn: async () => (await applicationsApi.get(guildId, appId)).data,
    enabled: !!guildId && !!appId,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: 5000,
  });

  const { data: settings } = useQuery({
    queryKey: ['guild-settings', guildId],
    queryFn: async () => (await guildsApi.getSettings(guildId)).data,
    enabled: !!guildId,
  });

  const { data: chat } = useQuery({
    queryKey: ['app-messages', guildId, appId],
    queryFn: async () => (await applicationsApi.messages(guildId, appId)).data,
    enabled: !!guildId && !!appId,
    refetchInterval: 5000,
  });

  let questions: Question[] = DEFAULT_QUESTIONS;
  try {
    const raw = settings?.settings?.application_questions;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) questions = parsed;
    }
  } catch { /* ignore */ }

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['application', guildId, appId] });
    queryClient.invalidateQueries({ queryKey: ['applications', guildId] });
  };

  const claim = useMutation({
    mutationFn: () => applicationsApi.claim(guildId, appId),
    onSuccess: invalidate,
    onError: (e: any) => setMsg(e.response?.data?.error || 'Ошибка'),
  });
  const decide = useMutation({
    mutationFn: (accepted: boolean) => applicationsApi.decide(guildId, appId, accepted, reason || undefined),
    onSuccess: invalidate,
    onError: (e: any) => setMsg(e.response?.data?.error || 'Ошибка'),
  });
  const send = useMutation({
    mutationFn: () => applicationsApi.postMessage(guildId, appId, text.trim()),
    onSuccess: () => {
      setText('');
      queryClient.invalidateQueries({ queryKey: ['app-messages', guildId, appId] });
    },
    onError: (e: any) => setMsg(e.response?.data?.error || 'Ошибка отправки'),
  });
  const remove = useMutation({
    mutationFn: (why?: string) => applicationsApi.delete(guildId, appId, why || reason || undefined),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['applications', guildId] });
      setMsg('✅ Заявка удалена. Кандидат может подать заново.');
    },
    onError: (e: any) => setMsg(e.response?.data?.error || 'Не удалось удалить заявку'),
  });

  if (isLoading) return <p className="text-gray-500">Загрузка...</p>;
  if (!app) return <p className="text-gray-500">Заявка не найдена.</p>;

  const answers: Record<string, string> = {};
  try {
    Object.assign(answers, JSON.parse(app.answers || '{}'));
  } catch { /* ignore */ }

  const isTaker = app.claimed_by === user?.discord_id;
  // После принятия/отклонения чат доступен только для чтения.
  const chatClosed = app.status === 'approved' || app.status === 'rejected';
  const canWrite = !chatClosed && (isTaker || isOwner);
  const canDecide = isAdmin && !!app.claimed_by && (isTaker || isOwner);
  const messages: any[] = asArray(chat?.messages);

  return (
    <div className="space-y-6">
      <Link to={`${guildBase}/applications`} className="btn btn-secondary inline-flex items-center gap-2">
        <ArrowLeft size={18} /> Все заявки
      </Link>

      {msg && <div className="p-3 bg-red-50 border border-red-300 text-red-800 rounded-lg">{msg}</div>}

      <div className="card">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
          <h1 className="text-2xl font-bold">Заявка #{app.id}</h1>
          <div className="flex items-center gap-2">
            <span className="px-3 py-1 rounded-full text-xs font-medium bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-300">
              {app.status}
            </span>
            {isAdmin && (
              <button
                onClick={() => {
                  const why = window.prompt('Удалить заявку? После удаления можно подать заново.\nПричина (для журнала):', 'Проверка — удалено для повторной подачи');
                  if (why !== null) remove.mutate(why);
                }}
                disabled={remove.isPending}
                className="btn btn-secondary px-3 text-red-600 dark:text-red-400 flex items-center gap-2"
                title="Удалить заявку"
              >
                <Trash2 size={16} /> Удалить
              </button>
            )}
          </div>
        </div>

        {app.kick_result && (
          <div className={`mb-4 p-3 rounded-lg text-sm ${
            app.kick_result === 'kicked'
              ? 'bg-green-50 text-green-800 dark:bg-green-900/20 dark:text-green-300'
              : 'bg-gray-50 text-gray-700 dark:bg-dark-700 dark:text-gray-300'
          }`}>
            <p className="font-semibold">👢 Проверка кика: {KICK_LABELS[app.kick_result] || app.kick_result}</p>
            {app.kick_detail && <p className="mt-1">{app.kick_detail}</p>}
            {app.kick_attempted_at && <p className="text-xs mt-1 opacity-70">Проверено: {app.kick_attempted_at}</p>}
          </div>
        )}
        <div className="flex flex-wrap gap-6 mb-4">
          <Person p={app.applicant} label="Кандидат" />
          <Person p={app.taker} label="Взял" />
        </div>
        <div className="space-y-3">
          {questions.map((q) => (
            <div key={q.id} className="p-3 bg-gray-50 dark:bg-dark-700 rounded-lg">
              <p className="text-xs text-gray-500 mb-1">{q.label}</p>
              <p className="whitespace-pre-wrap">{answers[q.id] || '—'}</p>
            </div>
          ))}
        </div>

        {app.status === 'pending' && (
          <div className="flex flex-wrap gap-2 mt-4">
            {isStaff && !app.claimed_by && (
              <button onClick={() => claim.mutate()} disabled={claim.isPending} className="btn btn-primary flex items-center gap-2">
                <Hand size={18} /> Взять
              </button>
            )}
            {isOwner && app.claimed_by && app.claimed_by !== user?.discord_id && (
              <button onClick={() => claim.mutate()} disabled={claim.isPending} className="btn btn-secondary flex items-center gap-2 text-sm">
                <Hand size={16} /> Перехватить (овнер)
              </button>
            )}
            {canDecide && (
              <>
                <input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Причина (для отклонения)"
                  className="input flex-1 min-w-[200px]"
                />
                <button onClick={() => decide.mutate(true)} disabled={decide.isPending} className="btn btn-primary flex items-center gap-2">
                  <CheckCircle size={18} /> Принять
                </button>
                <button onClick={() => decide.mutate(false)} disabled={decide.isPending} className="btn btn-secondary flex items-center gap-2">
                  <XCircle size={18} /> Отклонить
                </button>
              </>
            )}
          </div>
        )}
      </div>

      <div className="card">
        <h2 className="text-xl font-bold mb-3">Переписка с кандидатом</h2>
        {!app.claimed_by && (
          <p className="text-sm text-gray-500 mb-3">Чат откроется после того, как заявку кто-то возьмет.</p>
        )}
        <div className="space-y-2 max-h-96 overflow-y-auto mb-3">
          {messages.map((m: any) => {
            const mine = m.author_discord_id === user?.discord_id;
            return (
              <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[80%] px-3 py-2 rounded-lg text-sm ${
                    mine ? 'bg-primary-600 text-white' : 'bg-gray-100 dark:bg-dark-700'
                  }`}
                >
                  <p className="whitespace-pre-wrap">{m.content}</p>
                  <p className={`text-[11px] mt-1 ${mine ? 'text-primary-100' : 'text-gray-500'}`}>
                    {m.created_at} {m.from_site ? '' : '• Discord'}
                  </p>
                </div>
              </div>
            );
          })}
          {messages.length === 0 && <p className="text-sm text-gray-500">Пока тихо.</p>}
        </div>
        {chatClosed ? (
          <p className="text-sm text-gray-500">
            Переписка закрыта: заявка {app.status === 'approved' ? 'принята' : 'отклонена'}.
          </p>
        ) : canWrite ? (
          <div className="flex gap-2">
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && text.trim()) send.mutate();
              }}
              placeholder="Сообщение кандидату..."
              className="input flex-1"
            />
            <button onClick={() => send.mutate()} disabled={send.isPending || !text.trim()} className="btn btn-primary flex items-center gap-2">
              <Send size={18} />
            </button>
          </div>
        ) : (
          <p className="text-sm text-gray-500">Писать может только взявший заявку (или владелец).</p>
        )}
      </div>
    </div>
  );
}
