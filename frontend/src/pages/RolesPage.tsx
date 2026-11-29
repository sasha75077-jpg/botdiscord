import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { guildsApi, permissionsApi, asArray } from '@/lib/api';
import { useAuthStore } from '@/store/authStore';
import { useGuildParamSync } from '@/hooks/useGuildParamSync';
import { Shield, Users, AlertTriangle, CheckCircle, Search } from 'lucide-react';

interface DiscordRole {
  id: string;
  name: string;
  color: number;
  position: number;
}

interface DiscordMember {
  discord_id: string;
  username: string;
  handle: string;
  avatar: string | null;
  panel_role: string | null;
}

function RoleChecklist({
  roles,
  selected,
  onToggle,
  disabled,
}: {
  roles: DiscordRole[];
  selected: string[];
  onToggle: (id: string) => void;
  disabled?: boolean;
}) {
  const list = asArray(roles);
  return (
    <div className="max-h-64 overflow-y-auto border border-gray-200 dark:border-dark-600 rounded-lg divide-y divide-gray-100 dark:divide-dark-700">
      {list.map((r) => (
        <label
          key={r.id}
          className={`flex items-center gap-3 px-3 py-2 text-sm hover:bg-gray-50 dark:hover:bg-dark-700 ${
            disabled ? 'opacity-60' : 'cursor-pointer'
          }`}
        >
          <input
            type="checkbox"
            checked={selected.includes(r.id)}
            disabled={disabled}
            onChange={() => onToggle(r.id)}
            className="w-4 h-4"
          />
          <span
            className="w-3 h-3 rounded-full flex-shrink-0"
            style={{ backgroundColor: r.color ? `#${r.color.toString(16).padStart(6, '0')}` : '#99aab5' }}
          />
          <span className="flex-1 truncate">{r.name}</span>
          <span className="text-xs text-gray-400">{r.id}</span>
        </label>
      ))}
      {list.length === 0 && (
        <p className="px-3 py-4 text-sm text-gray-500">Нет ролей</p>
      )}
    </div>
  );
}

export default function RolesPage() {
  const { guildId: paramGuildId } = useParams<{ guildId: string }>();
  const { user } = useAuthStore();
  const queryClient = useQueryClient();
  // Глубокая ссылка на чужой сервер → переключение сессии (см. хук).
  useGuildParamSync();
  const isOwner = user?.role === 'owner';
  // Обычный админ берёт гильдию из JWT: пока сессия не переключена,
  // параметр URL мог бы отправить запрос со старым токеном → 403.
  // Owner читает любые серверы, поэтому для него URL — источник гильдии.
  const guildId = isOwner ? (paramGuildId ?? user?.guild_id) : user?.guild_id;

  const [adminIds, setAdminIds] = useState<string[]>([]);
  const [recruitIds, setRecruitIds] = useState<string[]>([]);
  const [contractClaimIds, setContractClaimIds] = useState<string[]>([]);
  const [manageIds, setManageIds] = useState<string[]>([]);
  const [familyIds, setFamilyIds] = useState<string[]>([]);
  const [firstRankIds, setFirstRankIds] = useState<string[]>([]);
  const [callRole, setCallRole] = useState('');
  const [selectedMemberId, setSelectedMemberId] = useState('');
  const [memberQuery, setMemberQuery] = useState('');
  const [manualMode, setManualMode] = useState(false);
  const [newDiscordId, setNewDiscordId] = useState('');
  const [newRole, setNewRole] = useState('recruiter');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const { data: guild } = useQuery({
    queryKey: ['guild', guildId],
    queryFn: async () => (await guildsApi.get(guildId!)).data,
    enabled: !!guildId,
  });
  const { data: discordRoles } = useQuery({
    queryKey: ['discord-roles', guildId],
    queryFn: async () => (await guildsApi.discordRoles(guildId!)).data.roles as DiscordRole[],
    enabled: !!guildId,
  });
  const { data: settings } = useQuery({
    queryKey: ['guild-settings', guildId],
    queryFn: async () => (await guildsApi.getSettings(guildId!)).data,
    enabled: !!guildId,
  });
  const { data: permissions } = useQuery({
    queryKey: ['permissions', guildId],
    queryFn: async () => (await permissionsApi.list(guildId!)).data,
  });
  const { data: membersData, isLoading: membersLoading, isError: membersError } = useQuery({
    queryKey: ['discord-members', guildId],
    queryFn: async () => (await guildsApi.discordMembers(guildId!)).data.members as DiscordMember[],
    enabled: !!guildId && (isOwner || user?.role === 'admin'),
    staleTime: 0,
    refetchOnMount: 'always',
  });
  const { data: logs } = useQuery({
    queryKey: ['bot-logs', guildId],
    queryFn: async () => (await guildsApi.botLogs(guildId!)).data,
    enabled: !!guildId,
  });
  useEffect(() => {
    const s = settings?.settings || {};
    const split = (v: any) => String(v || '').split(',').map((x: string) => x.trim()).filter(Boolean);
    setAdminIds(split(s.panel_admin_role_ids));
    setRecruitIds(split(s.panel_recruiter_role_ids));
    setContractClaimIds(split(s.contracts_claim_role_ids));
    setManageIds(split(s.bonus_manage_role_ids));
    setFamilyIds(split(s.family_member_role_ids));
    setFirstRankIds(split(s.first_rank_role_ids));
    setCallRole(String(s.applications_temp_role_id || ''));
  }, [settings]);

  const toggle = (list: string[], setList: (v: string[]) => void, id: string) =>
    setList(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  const saveBindings = useMutation({
    mutationFn: async () => {
      const payload: Record<string, string> = {};
      if (isOwner) {
        payload.panel_admin_role_ids = adminIds.join(',');
        payload.bonus_manage_role_ids = manageIds.join(',');
      }
      payload.family_member_role_ids = familyIds.join(',');
      payload.first_rank_role_ids = firstRankIds.join(',');
      payload.applications_temp_role_id = callRole;
      payload.panel_recruiter_role_ids = recruitIds.join(',');
      payload.contracts_claim_role_ids = contractClaimIds.join(',');
      await guildsApi.updateSettings(guildId!, payload);
    },
    onSuccess: () => {
      setMsg({ ok: true, text: 'Привязки сохранены, бот подхватит за ~10 минут' });
      queryClient.invalidateQueries({ queryKey: ['guild-settings', guildId] });
    },
    onError: (e: any) => setMsg({ ok: false, text: e.response?.data?.error || 'Ошибка сохранения' }),
  });

  const grant = useMutation({
    mutationFn: async () => {
      const target = manualMode ? newDiscordId.trim() : selectedMemberId;
      if (!target) throw new Error('Выбери участника');
      await permissionsApi.assign(guildId!, target, newRole);
    },
    onSuccess: () => {
      setMsg({ ok: true, text: 'Роль выдана' });
      setNewDiscordId('');
      setSelectedMemberId('');
      queryClient.invalidateQueries({ queryKey: ['permissions', guildId] });
      queryClient.invalidateQueries({ queryKey: ['discord-members', guildId] });
    },
    onError: (e: any) => setMsg({ ok: false, text: e.response?.data?.error || 'Ошибка выдачи' }),
  });

  const revoke = useMutation({
    mutationFn: async (discordId: string) => {
      await permissionsApi.remove(guildId!, discordId);
    },
    onSuccess: () => {
      setMsg({ ok: true, text: 'Роль снята' });
      queryClient.invalidateQueries({ queryKey: ['permissions', guildId] });
    },
    onError: (e: any) => setMsg({ ok: false, text: e.response?.data?.error || 'Ошибка снятия' }),
  });

  if (!guildId) {
    return <p className="text-gray-500">Выбери сервер в шапке.</p>;
  }

  const perms: any[] = asArray(permissions?.permissions);
  const logItems: any[] = asArray(logs?.logs);
  const grantRoles = isOwner ? ['admin', 'recruiter', 'user'] : ['recruiter', 'user'];
  const members: DiscordMember[] = asArray(membersData);
  const memberMap = new Map(members.map((m) => [m.discord_id, m]));
  const query = memberQuery.trim().toLowerCase();
  const filteredMembers = members.filter((m) =>
    !query || `${m.username} ${m.handle} ${m.discord_id}`.toLowerCase().includes(query)
  );
  const selectedMember = memberMap.get(selectedMemberId);
  const canGrant = manualMode ? !!newDiscordId.trim() : !!selectedMemberId;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold flex items-center gap-2">
          <Shield size={28} /> Роли — {guild?.guild_name || guildId}
        </h1>
        <p className="text-gray-600 dark:text-gray-400">
          Привязка Discord-ролей к правам панели. Можно выбирать несколько.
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

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="card">
          <h2 className="text-xl font-bold mb-1">Admin {isOwner ? '' : '(только овнер)'}</h2>
          <p className="text-sm text-gray-500 mb-3">Участники с этими ролями получают полный доступ.</p>
          <RoleChecklist
            roles={asArray(discordRoles)}
            selected={adminIds}
            onToggle={(id) => toggle(adminIds, setAdminIds, id)}
            disabled={!isOwner}
          />
        </div>
        <div className="card">
          <h2 className="text-xl font-bold mb-1">Recruiter</h2>
          <p className="text-sm text-gray-500 mb-3">Агитации и заявки (чтение).</p>
          <RoleChecklist
            roles={asArray(discordRoles)}
            selected={recruitIds}
            onToggle={(id) => toggle(recruitIds, setRecruitIds, id)}
          />
        </div>
        <div className="card">
          <h2 className="text-xl font-bold mb-1">Взятие контрактов</h2>
          <p className="text-sm text-gray-500 mb-3">
            Только участники с этими ролями смогут брать контракты (и решать по ним). Выбирается здесь — вручную такую роль выдать нельзя.
          </p>
          <RoleChecklist
            roles={asArray(discordRoles)}
            selected={contractClaimIds}
            onToggle={(id) => toggle(contractClaimIds, setContractClaimIds, id)}
          />
        </div>
        <div className="card">
          <h2 className="text-xl font-bold mb-1">Управление премиями и контрактами {isOwner ? '' : '(только овнер)'}</h2>
          <p className="text-sm text-gray-500 mb-3">
            Только эти роли смогут просматривать и принимать премии, а также удалять контракты с указанием причины.
            Принять/отклонить контракт по-прежнему может только тот, кто его взял (или владелец).
          </p>
          <RoleChecklist
            roles={asArray(discordRoles)}
            selected={manageIds}
            onToggle={(id) => toggle(manageIds, setManageIds, id)}
            disabled={!isOwner}
          />
          <p className="text-sm text-gray-500 mt-3">
            Каналы логов (решения по контрактам, премии, удаление контрактов) настраиваются
            во вкладке «Журнал действий».
          </p>
        </div>
      </div>
      {isOwner || user?.role === 'admin' ? (
        <div className="card">
          <h2 className="text-xl font-bold mb-1">Член семьи (FAMQ)</h2>
          <p className="text-sm text-gray-500 mb-3">
            У кого эти роли — уже в семье, заявку подать не сможет (ни с сайта, ни из Discord).
          </p>
          <RoleChecklist
            roles={asArray(discordRoles)}
            selected={familyIds}
            onToggle={(id) => toggle(familyIds, setFamilyIds, id)}
          />
        </div>
      ) : null}
      {isOwner || user?.role === 'admin' ? (
        <div className="card">
          <h2 className="text-xl font-bold mb-1">Первый ранг (уже в семье)</h2>
          <p className="text-sm text-gray-500 mb-3">
            Выдается вместе с ролью члена семьи при принятии заявки. С этими ролями повторную заявку подать нельзя.
          </p>
          <RoleChecklist
            roles={asArray(discordRoles)}
            selected={firstRankIds}
            onToggle={(id) => toggle(firstRankIds, setFirstRankIds, id)}
          />
        </div>
      ) : null}
      {isOwner || user?.role === 'admin' ? (
        <div className="card">
          <h2 className="text-xl font-bold mb-1">Обзвон (роль при взятии)</h2>
          <p className="text-sm text-gray-500 mb-3">
            Выдается кандидату, когда рекрутер берет заявку на рассмотрение. Снимается при решении.
          </p>
          <select
            value={callRole}
            onChange={(e) => setCallRole(e.target.value)}
            className="input w-full max-w-md"
          >
            <option value="">— не выбрана —</option>
            {(discordRoles || []).map((r) => (
              <option key={r.id} value={r.id}>{r.name}</option>
            ))}
          </select>
        </div>
      ) : null}
      <button onClick={() => saveBindings.mutate()} disabled={saveBindings.isPending} className="btn btn-primary">
        {saveBindings.isPending ? 'Сохранение...' : 'Сохранить привязки'}
      </button>

      <div className="card">
        <h2 className="text-xl font-bold mb-1 flex items-center gap-2">
          <Users size={22} /> Выдать роль вручную
        </h2>
        <p className="text-sm text-gray-500 mb-4">
          Выбери участника из списка — Discord ID подставится сам, вводить его вручную не нужно.
        </p>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs text-gray-500 mb-1 flex items-center gap-1">
              <Search size={13} /> Поиск по имени или ID
            </label>
            <input
              value={memberQuery}
              onChange={(e) => setMemberQuery(e.target.value)}
              placeholder="Например: Moonlight"
              className="input w-full"
            />
            <div className="max-h-72 overflow-y-auto border border-gray-200 dark:border-dark-600 rounded-lg divide-y divide-gray-100 dark:divide-dark-700 mt-2">
              {membersLoading && <p className="p-3 text-sm text-gray-500">Загружаю участников сервера…</p>}
              {membersError && (
                <p className="p-3 text-sm text-red-600 dark:text-red-400">
                  Не удалось получить список участников. Можно включить ввод ID вручную ниже.
                </p>
              )}
              {!membersLoading && !membersError && filteredMembers.length === 0 && (
                <p className="p-3 text-sm text-gray-500">Никого не найдено.</p>
              )}
              {filteredMembers.map((m) => (
                <button
                  key={m.discord_id}
                  type="button"
                  onClick={() => setSelectedMemberId(m.discord_id)}
                  className={`w-full flex items-center gap-3 p-2 text-left text-sm hover:bg-gray-50 dark:hover:bg-dark-700 ${
                    selectedMemberId === m.discord_id
                      ? 'bg-primary-50 dark:bg-primary-900/20 ring-1 ring-primary-500'
                      : ''
                  }`}
                >
                  {m.avatar ? (
                    <img src={m.avatar} alt="" className="w-8 h-8 rounded-full flex-shrink-0" />
                  ) : (
                    <div className="w-8 h-8 rounded-full bg-gray-200 dark:bg-dark-600 flex items-center justify-center font-bold flex-shrink-0">
                      {m.username[0] || '?'}
                    </div>
                  )}
                  <span className="flex-1 min-w-0">
                    <span className="block font-semibold truncate">{m.username}</span>
                    <span className="block text-xs text-gray-500 truncate">
                      {m.panel_role ? `Право: ${m.panel_role}` : m.handle}
                    </span>
                  </span>
                  <span className="text-[11px] font-mono text-gray-400 flex-shrink-0">{m.discord_id}</span>
                </button>
              ))}
            </div>
            <label className="flex items-center gap-2 mt-2 text-sm text-gray-500">
              <input
                type="checkbox"
                checked={manualMode}
                onChange={(e) => setManualMode(e.target.checked)}
                className="w-4 h-4"
              />
              Не нашел в списке — ввести Discord ID вручную
            </label>
            {manualMode && (
              <input
                value={newDiscordId}
                onChange={(e) => setNewDiscordId(e.target.value)}
                placeholder="Discord ID пользователя"
                className="input w-full mt-2"
              />
            )}
          </div>

          <div className="space-y-3">
            <div className="p-3 rounded-lg bg-gray-50 dark:bg-dark-700">
              <p className="text-xs text-gray-500 mb-1">Выбранный участник</p>
              {selectedMember && !manualMode ? (
                <div className="flex items-center gap-2">
                  {selectedMember.avatar && (
                    <img src={selectedMember.avatar} alt="" className="w-8 h-8 rounded-full" />
                  )}
                  <div className="min-w-0">
                    <p className="font-semibold truncate">{selectedMember.username}</p>
                    <p className="text-xs font-mono text-gray-500">{selectedMember.discord_id}</p>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-gray-500">
                  {manualMode ? (newDiscordId || 'Введи Discord ID') : 'Выбери участника в списке'}
                </p>
              )}
            </div>
            <label className="block text-xs text-gray-500">Роль</label>
            <select value={newRole} onChange={(e) => setNewRole(e.target.value)} className="input w-full">
              {grantRoles.map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
            <button
              onClick={() => grant.mutate()}
              disabled={grant.isPending || !canGrant}
              className="btn btn-primary disabled:opacity-40"
            >
              Выдать роль
            </button>
            {!isOwner && (
              <p className="text-sm text-gray-500">Админ может выдавать только recruiter/user.</p>
            )}
          </div>
        </div>
      </div>

      <div className="card">
        <h2 className="text-xl font-bold mb-3">Назначенные роли ({perms.length})</h2>
        <div className="space-y-2">
          {perms.map((p: any) => (
            <div key={p.discord_id} className="flex items-center justify-between p-3 bg-gray-50 dark:bg-dark-700 rounded-lg">
              <div>
                <p className="font-semibold">{memberMap.get(p.discord_id)?.username || p.discord_id}</p>
                <p className="text-xs font-mono text-gray-400">{p.discord_id}</p>
                <p className="text-sm text-gray-500">
                  {p.role} • {p.assigned_by === 'discord-sync' ? 'авто (Discord-роль)' : `выдал: ${p.assigned_by || '—'}`}
                </p>
              </div>
              <button
                onClick={() => revoke.mutate(p.discord_id)}
                disabled={revoke.isPending || (!isOwner && (p.role === 'admin' || p.role === 'owner'))}
                className="btn btn-secondary text-sm disabled:opacity-40"
              >
                Снять
              </button>
            </div>
          ))}
          {perms.length === 0 && <p className="text-gray-500 text-sm">Пока никого.</p>}
        </div>
      </div>

      <div className="card">
        <h2 className="text-xl font-bold mb-3">Журнал ошибок бота</h2>
        <div className="space-y-2 max-h-80 overflow-y-auto">
          {logItems.map((l: any) => (
            <div key={l.id} className="p-3 bg-gray-50 dark:bg-dark-700 rounded-lg text-sm">
              <p>{l.message}</p>
              <p className="text-xs text-gray-500 mt-1">{l.created_at} • {l.source}</p>
            </div>
          ))}
          {logItems.length === 0 && <p className="text-gray-500 text-sm">Ошибок нет.</p>}
        </div>
      </div>
    </div>
  );
}
