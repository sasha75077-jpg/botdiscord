import { Snowflake } from 'lucide-react';
import { useWinterStore } from '@/store/winterStore';

/** Переключатель зимнего вайба — рядом с переключателем темы. */
export default function WinterToggle() {
  const enabled = useWinterStore((s) => s.enabled);
  const toggle = useWinterStore((s) => s.toggle);
  return (
    <button
      onClick={toggle}
      title={enabled ? 'Зимний вайб: включён (нажми чтобы выключить)' : 'Зимний вайб: выключен (нажми чтобы включить)'}
      aria-pressed={enabled}
      className={`p-2 rounded-lg transition-colors ${
        enabled
          ? 'text-sky-500 bg-sky-100 dark:text-sky-300 dark:bg-sky-900/30 hover:bg-sky-200 dark:hover:bg-sky-900/50'
          : 'text-gray-400 hover:text-gray-600 hover:bg-gray-100 dark:hover:text-gray-200 dark:hover:bg-dark-700'
      }`}
    >
      <Snowflake size={20} className={enabled ? 'animate-pulse' : ''} />
    </button>
  );
}
