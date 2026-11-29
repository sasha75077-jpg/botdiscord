import { useAuthStore } from '@/store/authStore';
import { ExternalLink, LogOut, Server, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import NewApplicationPage from '@/pages/applications/NewApplicationPage';

export interface FamilyStatus {
  in_family: boolean;
  guild_id: string | null;
  guilds: Array<{
    id: string;
    name: string;
    icon_url: string | null;
    member: boolean;
    has_family_role: boolean;
    invite_url: string | null;
    invite_title: string | null;
  }>;
}

/** Gate после Discord-логина: заявка прямо в окне авторизации или приглашения. */
export default function FamilyGatePage({ status }: { status: FamilyStatus }) {
  const { user, logout } = useAuthStore();
  const memberGuilds = status.guilds.filter((g) => g.member);
  const displayName = user?.global_name || user?.username || 'Discord-участник';

  return (
    <div className="min-h-screen bg-gradient-to-br from-primary-500 to-primary-700 dark:from-dark-900 dark:to-dark-800 px-4 py-10">
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="card p-6">
          <div className="flex items-center gap-4">
            {user?.avatar ? (
              <img src={user.avatar} alt="" className="w-14 h-14 rounded-full" />
            ) : (
              <div className="w-14 h-14 rounded-full bg-primary-100 dark:bg-primary-900/30 flex items-center justify-center text-primary-700 dark:text-primary-300 font-bold text-xl">
                {displayName[0]?.toUpperCase()}
              </div>
            )}
            <div className="flex-1 min-w-0">
              <p className="font-bold text-lg truncate">{displayName}</p>
              <p className="text-sm text-gray-500 flex items-center gap-1">
                <Users size={14} /> Discord подключён
              </p>
            </div>
            <button onClick={logout} className="btn btn-secondary flex items-center gap-2">
              <LogOut size={16} /> Выйти
            </button>
          </div>
        </div>

        {memberGuilds.length === 0 ? (
          <>
            <div className="text-center text-primary-100">
              <h1 className="text-3xl font-bold text-white mb-2">Вступи в семью</h1>
              <p>Ты пока не состоишь ни на одном сервере бота. Выбери сервер ниже и заходи снова.</p>
            </div>
            <div className="space-y-4">
              {status.guilds.filter((g) => g.invite_url).map((g) => (
                <div key={g.id} className="card">
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-full bg-primary-100 dark:bg-primary-900/30 flex items-center justify-center flex-shrink-0">
                      <Server className="text-primary-600 dark:text-primary-400" size={22} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <h2 className="font-bold truncate">{g.invite_title || g.name}</h2>
                      <p className="text-sm text-gray-500">Discord-сервер семьи</p>
                    </div>
                    <a
                      href={g.invite_url || '#'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-primary flex items-center gap-2 flex-shrink-0"
                    >
                      Вступить <ExternalLink size={16} />
                    </a>
                  </div>
                </div>
              ))}
            </div>
            <div className="card p-4 text-center">
              <Link to="/docs" className="text-primary-700 dark:text-primary-300 font-medium">
                Документация для игроков
              </Link>
            </div>
          </>
        ) : (
          <>
            <div className="text-primary-100">
              <h1 className="text-3xl font-bold text-white mb-2">Заявка в семью</h1>
              <p>
                Ты уже на сервере, но у тебя нет роли члена семьи и первого ранга.
                Заполни заявку здесь — после одобрения бот выдаст обе роли.
              </p>
            </div>
            <div className="card p-4">
              <NewApplicationPage embedded />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
