// Разделы каталога: все игры, обычные и NSFW. Стоят над витриной — первое,
// что видно при входе в магазин; выбор запоминается между заходами.
import type { GameKind } from './extraFilters';

const TABS: { id: GameKind; label: string }[] = [
  { id: '', label: 'Все игры' },
  { id: 'regular', label: 'Обычные' },
  { id: 'adult', label: 'NSFW' },
];

const nf = new Intl.NumberFormat('ru-RU');

export default function CatalogKindTabs({ value, counts, onChange }: {
  value: GameKind;
  /** число игр в разделе с учётом остальных фильтров; null — ещё неизвестно (18+ не подтверждён) */
  counts: Record<'' | 'regular' | 'adult', number | null>;
  onChange: (kind: GameKind) => void;
}) {
  return (
    <div className="tl-tabs mb-6" role="tablist" aria-label="Раздел каталога">
      {TABS.map((t) => (
        <button
          key={t.id || 'all'}
          type="button"
          role="tab"
          aria-selected={value === t.id}
          className={`tl-tab${value === t.id ? ' active' : ''}`}
          onClick={() => onChange(t.id)}
        >
          {t.label}
          {t.id === 'adult' && <span className="tl-chip nsfw">18+</span>}
          {counts[t.id] !== null && (
            <span className="tl-term text-[14px] font-normal tracking-normal normal-case text-[var(--muted-2)]">{nf.format(counts[t.id] as number)}</span>
          )}
        </button>
      ))}
    </div>
  );
}
