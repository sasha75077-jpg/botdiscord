interface Props {
  count: number;
  active?: boolean;
}

/** Компактный счётчик ожидающих записей для пунктов сайдбара. */
export default function SidebarBadge({ count, active = false }: Props) {
  if (!count) return null;

  return (
    <span
      title={`${count} ожидает`}
      className={`ml-auto min-w-[20px] h-5 px-1.5 rounded-full text-xs font-semibold flex items-center justify-center ${
        active
          ? 'bg-primary-600 text-white'
          : 'bg-primary-100 text-primary-700 dark:bg-primary-900/40 dark:text-primary-300'
      }`}
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}
