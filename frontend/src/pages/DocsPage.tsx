import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, ExternalLink, ArrowLeft, Snowflake } from 'lucide-react';
import { useAuthStore } from '@/store/authStore';
import { DOCS, PANEL_LINKS, type DocSet } from '@/lib/docs';

const TABS: Array<{ id: DocSet['id']; name: string }> = [
  { id: 'user', name: 'Для пользователей' },
  { id: 'admin', name: 'Для администраторов' },
  { id: 'owner', name: 'Для владельца' },
];

/** Переиспользуемый блок документации (используется и в профиле owner). */
export function DocsView({ doc }: { doc: DocSet }) {
  return (
    <div className="space-y-6">
      <div className="card">
        <h2 className="text-2xl font-bold flex items-center gap-2">
          <BookOpen size={24} /> {doc.title}
        </h2>
        <p className="text-gray-600 dark:text-gray-400 mt-1">{doc.subtitle}</p>
      </div>

      <div className="card">
        <h3 className="text-xl font-bold mb-3 flex items-center gap-2">
          <ExternalLink size={20} /> Ссылки на панели
        </h3>
        <div className="grid gap-3 md:grid-cols-2">
          {PANEL_LINKS.map((link) => (
            <a
              key={link.url}
              href={link.url}
              target="_blank"
              rel="noreferrer"
              className="block p-4 rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-900/20 hover:bg-sky-100 dark:hover:bg-sky-900/40 transition-colors"
            >
              <p className="font-semibold text-primary-700 dark:text-primary-300 flex items-center gap-2">
                {link.label} <ExternalLink size={14} />
              </p>
              <p className="text-xs text-gray-500 dark:text-gray-400 break-all">{link.url}</p>
              <p className="text-sm text-gray-600 dark:text-gray-300 mt-1">{link.hint}</p>
            </a>
          ))}
        </div>
      </div>

      {doc.sections.map((section, i) => (
        <div className="card" key={section.title}>
          <h3 className="text-xl font-bold mb-3">{section.title}</h3>
          <ul className="space-y-2">
            {section.lines.map((line, j) => (
              <li key={j} className="flex gap-3 text-sm leading-relaxed text-gray-700 dark:text-gray-300">
                <span className="text-primary-500 mt-1">▸</span>
                <span>{line}</span>
              </li>
            ))}
          </ul>
          {i === doc.sections.length - 1 && (
            <p className="mt-4 text-xs text-gray-400 flex items-center gap-1">
              <Snowflake size={14} /> MajesticBotFam Panel · документация
            </p>
          )}
        </div>
      ))}

      <Link to="/" className="btn btn-secondary inline-flex items-center gap-2">
        <ArrowLeft size={16} /> На главную
      </Link>
    </div>
  );
}

export default function DocsPage() {
  const { user } = useAuthStore();
  const role = user?.role;
  const available = TABS.filter((t) => {
    // Документация владельца живёт только в его профиле, не в общем разделе.
    if (role === 'owner') return t.id !== 'owner';
    if (role === 'admin') return t.id === 'admin' || t.id === 'user';
    return t.id === 'user';
  });
  const [active, setActive] = useState<DocSet['id']>(available[0]?.id || 'user');

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold flex items-center gap-2">
        <BookOpen size={28} /> Документация
      </h1>

      {available.length > 1 && (
        <div className="flex gap-2 flex-wrap">
          {available.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActive(tab.id)}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                active === tab.id
                  ? 'bg-primary-600 text-white shadow-lg shadow-primary-500/20'
                  : 'bg-gray-100 dark:bg-dark-700 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-dark-600'
              }`}
            >
              {tab.name}
            </button>
          ))}
        </div>
      )}

      <DocsView doc={DOCS[active]} />
    </div>
  );
}
