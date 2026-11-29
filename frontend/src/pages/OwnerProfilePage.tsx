import { Link } from 'react-router-dom';
import { User as UserIcon, Shield, ExternalLink } from 'lucide-react';
import { useAuthStore } from '@/store/authStore';
import { DocsView } from '@/pages/DocsPage';
import { DOCS } from '@/lib/docs';

export default function OwnerProfilePage() {
  const { user } = useAuthStore();
  const name = user?.global_name || user?.username || user?.email || 'Владелец';

  return (
    <div className="space-y-6">
      <div className="card">
        <h1 className="text-3xl font-bold flex items-center gap-2 mb-4">
          <UserIcon size={28} /> Профиль владельца
        </h1>
        <div className="flex items-center gap-4">
          {user?.avatar ? (
            <img src={user.avatar} alt="" className="w-16 h-16 rounded-full object-cover" />
          ) : (
            <div className="w-16 h-16 rounded-full bg-primary-600 flex items-center justify-center text-white text-2xl font-bold">
              {name[0].toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <p className="text-xl font-semibold truncate">{name}</p>
            <p className="text-sm text-gray-500 dark:text-gray-400 flex items-center gap-1">
              <Shield size={14} /> Владелец
            </p>
            {user?.email && <p className="text-xs text-gray-400 truncate">{user.email}</p>}
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link to="/docs" className="btn btn-secondary inline-flex items-center gap-2">
            Полная документация <ExternalLink size={14} />
          </Link>
          <a
            href="https://sasha75077-jpg.github.io/botdiscord/#/"
            target="_blank"
            rel="noreferrer"
            className="btn btn-secondary inline-flex items-center gap-2"
          >
            Панель (GitHub Pages) <ExternalLink size={14} />
          </a>
          <a
            href="https://melancholia-panel.sasha75077.workers.dev/#/"
            target="_blank"
            rel="noreferrer"
            className="btn btn-secondary inline-flex items-center gap-2"
          >
            Панель (Worker) <ExternalLink size={14} />
          </a>
        </div>
      </div>

      <DocsView doc={DOCS.owner} />
    </div>
  );
}
