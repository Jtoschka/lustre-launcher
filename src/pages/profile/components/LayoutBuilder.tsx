import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { IconCheck, IconGripVertical, IconLayoutGrid, IconPlus, IconRestore } from '@tabler/icons-react';
import ProfilePage from '../Profile';
import LayoutCanvas from './LayoutCanvas';
import { DEFAULT_ORDER, PROFILE_BLOCKS, defaultRows, parseLayout, serializeLayout, type Rows } from '../profileLayout';
import { useLayoutDnd } from '../useLayoutDnd';

type Props = {
  /** profile_layout из формы */
  value: string;
  onChange: (value: string) => void;
  /** несохранённые поля формы (имя, баннер, тема…) — чтобы профиль в конструкторе был как после сохранения */
  profile: Record<string, unknown>;
  onClose: () => void;
  /** Сохранить настройки профиля (вместе с раскладкой), не закрывая конструктор */
  onSave: () => void;
  saving: boolean;
  /** есть несохранённые изменения в форме настроек */
  dirty: boolean;
  /** только что сохранено */
  saved: boolean;
};

/**
 * Конструктор страницы профиля — отдельное окно во весь экран поверх настроек.
 * Справа — ваш настоящий профиль с настоящими блоками (1:1, как его увидят гости), блоки
 * перетаскиваются прямо на нём. Слева — палитра блоков, которых нет на странице.
 * Изменения попадают в форму настроек; «Сохранить» здесь же сохраняет их, не закрывая окно.
 */
export default function LayoutBuilder({ value, onChange, profile, onClose, onSave, saving, dirty, saved }: Props) {
  const [initial, setInitial] = useState(value);
  // после сохранения «Отменить изменения» откатывает к сохранённой раскладке, а не к той, что была при открытии
  useEffect(() => { if (saved && !dirty) setInitial(value); }, [saved, dirty, value]);
  const rows: Rows = parseLayout(value) || defaultRows();
  const isDefault = !value;
  const commit = (next: Rows) => onChange(serializeLayout(next));
  const dnd = useLayoutDnd(rows, commit);
  const placed = new Set(rows.flat());
  const palette = DEFAULT_ORDER.filter((id) => !placed.has(id));

  // Esc — закрыть; прокрутку страницы под окном блокируем
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [onClose]);

  const cancel = () => { onChange(initial); onClose(); };

  return createPortal(
    <div className="fixed inset-0 z-[80] flex flex-col bg-[#060309] text-left" role="dialog" aria-modal="true" aria-label="Конструктор страницы профиля">
      {/* ===== ВЕРХНЯЯ ПАНЕЛЬ ===== */}
      <header className="flex flex-wrap items-center gap-3 border-b border-[var(--line-2)] bg-[rgba(12,7,20,.97)] px-5 py-3">
        <IconLayoutGrid size={18} className="text-accent" />
        <div className="min-w-0">
          <h2 className="tl-head text-[12px] font-bold uppercase tracking-[.16em] text-white" style={{ textShadow: 'var(--glow-sm)' }}>Конструктор страницы</h2>
          <p className="tl-term text-[15px] tl-muted">
            {isDefault ? 'Сейчас стандартный вид — первое изменение сделает раскладку вашей. ' : ''}
            Так профиль увидят гости. Перетаскивайте блоки прямо на странице.
          </p>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* ===== ПАЛИТРА ===== */}
        <aside
          {...dnd.paletteProps}
          className={`flex w-[280px] shrink-0 flex-col gap-2 overflow-y-auto border-r p-4 transition-colors custom-scrollbar ${
            dnd.overPalette ? 'border-[var(--pink)] bg-[rgb(var(--accent-rgb)/.08)]' : 'border-[var(--line)] bg-[rgba(10,6,17,.95)]'
          }`}
          aria-label="Палитра блоков"
        >
          <p className="tl-head text-[11px] font-bold uppercase tracking-[.16em] tl-muted">Палитра блоков</p>
          {dnd.overPalette ? (
            <p className="tl-term border border-dashed border-[var(--pink)] p-3 text-[16px] text-white">Отпустите — блок уберётся со страницы</p>
          ) : palette.length === 0 ? (
            <p className="tl-term text-[15px] leading-snug text-[var(--muted-2)]">Все блоки уже на странице. Перетащите сюда лишний, чтобы скрыть его.</p>
          ) : null}
          {palette.map((id) => {
            const meta = PROFILE_BLOCKS[id];
            return (
              <div
                key={id}
                draggable
                onDragStart={(e) => dnd.startDrag(e, id)}
                onDragEnd={dnd.endDrag}
                className={`flex cursor-grab items-center gap-2 border border-[var(--line-2)] bg-[rgba(20,12,32,.95)] px-2.5 py-3 active:cursor-grabbing hover:border-[rgb(var(--accent-rgb)/.7)] ${dnd.drag === id ? 'opacity-40' : ''}`}
              >
                <IconGripVertical size={15} className="shrink-0 text-[var(--muted)]" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="tl-head block text-[11px] font-bold uppercase tracking-[.1em] text-white">{meta.title}</span>
                  <span className="tl-term block text-[14px] leading-tight tl-muted">{meta.hint}</span>
                  {meta.note && <span className="tl-term block text-[13px] text-amber-300">{meta.note}</span>}
                </span>
                <button
                  type="button"
                  onClick={() => commit([...rows, [id]])}
                  className="grid h-7 w-7 shrink-0 place-items-center border border-[var(--line)] text-[var(--muted)] hover:border-[var(--line-2)] hover:text-white"
                  aria-label={`Добавить «${meta.title}» в конец страницы`}
                  title="Добавить в конец страницы"
                >
                  <IconPlus size={14} />
                </button>
              </div>
            );
          })}

          <div className="tl-term mt-auto border-t border-[var(--line)] pt-3 text-[14px] leading-snug text-[var(--muted-2)]">
            <p>• Между рядами — новый ряд во всю ширину.</p>
            <p>• На блок — встанет слева или справа, ряд поделится поровну (до 3).</p>
            <p>• Сюда, в палитру, — убрать со страницы.</p>
            <p>• Стена всегда внизу страницы — её не двигают.</p>
          </div>
        </aside>

        {/* ===== ВАШ ПРОФИЛЬ ===== */}
        <div className="min-w-0 flex-1 overflow-y-auto custom-scrollbar">
          <ProfilePage
            layoutEdit={{
              profile,
              renderCanvas: (blocks, wall, panel) => <LayoutCanvas rows={rows} blocks={blocks} pinned={wall} panel={panel} dnd={dnd} commit={commit} />,
            }}
          />
        </div>
      </div>

      {/* ===== НИЖНЯЯ ПАНЕЛЬ: действия всегда на экране, как бы далеко ни прокрутили профиль ===== */}
      <footer className="flex flex-wrap items-center gap-3 border-t border-[var(--line-2)] bg-[rgba(8,5,15,.96)] px-5 py-3 shadow-[0_-10px_30px_rgba(0,0,0,.5)] backdrop-blur-md">
        <span className={`tl-term flex items-center gap-2 text-[16px] ${dirty ? 'text-amber-300' : 'text-[var(--muted-2)]'}`}>
          <span className={`h-2 w-2 ${dirty ? 'bg-amber-300' : 'bg-emerald-400'}`} />
          {saving ? 'Сохраняем…' : dirty ? 'Есть несохранённые изменения' : saved ? 'Изменения сохранены' : 'Изменений нет'}
        </span>
        <div className="ml-auto flex flex-wrap gap-2">
          {!isDefault && (
            <button type="button" onClick={() => onChange('')} className="tl-btn ghost" title="Вернуть стандартный вид с боковой колонкой">
              <IconRestore size={14} /> Стандартный вид
            </button>
          )}
          <button type="button" onClick={cancel} className="tl-btn ghost">Отменить изменения</button>
          <button type="button" onClick={onClose} className="tl-btn ghost">Закрыть</button>
          <button type="button" onClick={onSave} disabled={saving || !dirty} className="tl-btn solid disabled:opacity-50" title={dirty ? 'Сохранить раскладку профиля' : 'Изменений нет'}>
            <IconCheck size={14} /> {saving ? 'Сохраняем…' : saved && !dirty ? 'Сохранено' : 'Сохранить'}
          </button>
        </div>
      </footer>
    </div>,
    document.body,
  );
}
