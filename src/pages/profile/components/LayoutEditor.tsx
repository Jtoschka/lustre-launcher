import { IconLayoutGrid, IconRestore } from '@tabler/icons-react';
import { PROFILE_BLOCKS, defaultRows, parseLayout } from '../profileLayout';

type Props = {
  /** profile_layout из формы: JSON-строка или '' (стандартный вид) */
  value: string;
  onChange: (value: string) => void;
  /** открыть конструктор во весь экран (LayoutBuilder) */
  onOpenBuilder: () => void;
};

const HEAD = 'tl-head text-[11px] font-bold uppercase tracking-[0.16em]';

/**
 * Раскладка страницы во вкладке настроек: схема текущих рядов и вход в конструктор.
 * Сами блоки расставляются в LayoutBuilder — поверх настоящего профиля.
 */
export default function LayoutEditor({ value, onChange, onOpenBuilder }: Props) {
  const saved = parseLayout(value);
  const rows = saved || defaultRows();

  return (
    <div className="tl-panel p-[22px]">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <h3 className={`${HEAD} flex items-center gap-2 text-white`}><IconLayoutGrid size={15} className="text-accent" /> Раскладка блоков</h3>
        {saved && (
          <button type="button" onClick={() => onChange('')} className="tl-btn ghost ml-auto !py-1.5" title="Вернуть стандартный вид с боковой колонкой">
            <IconRestore size={13} /> Стандартный вид
          </button>
        )}
      </div>
      <p className="tl-term mb-4 text-[16px] leading-relaxed tl-muted">
        {saved
          ? 'У профиля ваша раскладка. Откройте конструктор, чтобы переставить блоки прямо на своей странице.'
          : 'Сейчас стандартный вид: основная колонка и боковая. В конструкторе вы увидите свой профиль целиком и сможете расставить блоки как захотите — рядами, до трёх в ряд.'}
      </p>

      <button
        type="button"
        onClick={onOpenBuilder}
        className="group block w-full border border-[var(--line-2)] bg-[rgba(8,5,15,.55)] p-3 text-left transition-colors hover:border-[rgb(var(--accent-rgb)/.8)]"
        aria-label="Открыть конструктор страницы"
      >
        <div className="mb-1.5 h-7 border border-[var(--line)] bg-[linear-gradient(90deg,rgba(131,56,236,.2),transparent)]" />
        <div className="flex flex-col gap-1.5">
          {rows.map((row) => (
            <div key={row.join('|')} className="flex gap-1.5">
              {row.map((id) => (
                <span key={id} className="tl-term min-w-0 flex-1 truncate border border-[var(--line-2)] bg-[rgb(var(--accent-rgb)/.08)] px-2 py-1.5 text-[13px] text-pearl/80">
                  {PROFILE_BLOCKS[id].title}
                </span>
              ))}
            </div>
          ))}
          {!rows.length && <span className="tl-term py-3 text-center text-[14px] tl-muted">Все блоки скрыты</span>}
        </div>
      </button>

      <button type="button" onClick={onOpenBuilder} className="tl-btn solid mt-4">
        <IconLayoutGrid size={14} /> Открыть конструктор
      </button>
    </div>
  );
}
