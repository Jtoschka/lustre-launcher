type ProfileTabsProps = {
  activeTab: string;
  onSelect: (tab: string) => void;
  /** счётчики у вкладок (например, число игр) */
  counts?: Partial<Record<'overview' | 'games' | 'inventory', number>>;
  /** справа в полосе (например, «Раскладка» на своём профиле) */
  aside?: React.ReactNode;
};

// Вкладки профиля — отдельная полоса во всю ширину под шапкой; прилипает к верху при прокрутке,
// чтобы перейти в другой раздел, не возвращаясь к шапке.
export default function ProfileTabs({ activeTab, onSelect, counts, aside }: ProfileTabsProps) {
  return (
    <nav aria-label="Разделы профиля" className="sticky top-0 z-20 mt-4 flex flex-wrap border-y border-[var(--line)] bg-[rgba(8,5,15,.92)] backdrop-blur-md">
      {[
        { id: 'overview' as const, label: 'Обзор' },
        { id: 'games' as const, label: 'Игры' },
        { id: 'inventory' as const, label: 'Инвентарь' },
      ].map((t) => {
        const active = activeTab === t.id;
        const count = counts?.[t.id];
        return (
          <button
            key={t.id}
            type="button"
            onClick={() => onSelect(t.id)}
            aria-current={active ? 'page' : undefined}
            className={`tl-head border-b-2 px-5 py-3.5 text-[11px] font-bold uppercase tracking-[.16em] transition-colors ${active ? 'border-[var(--pink)] bg-[rgb(var(--accent-rgb)/.1)] text-white' : 'border-transparent text-[var(--muted)] hover:text-white'}`}
          >
            {t.label}
            {typeof count === 'number' && count > 0 && <span className="ml-2 text-[var(--muted-2)]">{count}</span>}
          </button>
        );
      })}
      {aside && <div className="ml-auto flex items-center pr-2">{aside}</div>}
    </nav>
  );
}
