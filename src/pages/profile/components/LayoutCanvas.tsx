import type { ReactNode } from 'react';
import { IconArrowDown, IconArrowLeft, IconArrowRight, IconArrowUp, IconGripVertical, IconLock, IconPlus, IconX } from '@tabler/icons-react';
import { MAX_PER_ROW, PROFILE_BLOCKS, removeBlock, type BlockId, type Rows } from '../profileLayout';
import type { LayoutDnd } from '../useLayoutDnd';

type Props = {
  rows: Rows;
  /** настоящие блоки профиля — те же, что видят гости */
  blocks: Record<BlockId, ReactNode>;
  /** «Стена» — закреплена внизу, не перетаскивается */
  pinned?: ReactNode;
  /** Правая панель профиля (статус и меню, друзья, значки) — видна как на странице, но не редактируется */
  panel?: ReactNode;
  dnd: LayoutDnd;
  commit: (next: Rows) => void;
};

/**
 * Холст конструктора поверх настоящего профиля: блоки рисуются как на странице (1:1), а сверху —
 * слой для перетаскивания. Клики внутрь блоков отключены, чтобы случайно не уйти со страницы.
 * Пустой блок (нет данных) показывается заглушкой — гости его не увидят.
 */
export default function LayoutCanvas({ rows, blocks, pinned, panel, dnd, commit }: Props) {
  const moveRow = (r: number, to: number) => {
    if (to < 0 || to >= rows.length) return;
    const next = [...rows];
    const [row] = next.splice(r, 1);
    next.splice(to, 0, row);
    commit(next);
  };
  const moveInRow = (r: number, c: number, to: number) => {
    if (to < 0 || to >= rows[r].length) return;
    const next = rows.map((x) => [...x]);
    [next[r][c], next[r][to]] = [next[r][to], next[r][c]];
    commit(next);
  };

  const gap = (index: number, last = false) => {
    const active = dnd.target?.kind === 'row' && dnd.target.index === index;
    if (active) {
      return (
        <div onDragOver={(e) => dnd.overGap(e, index)} className="my-2 flex h-24 items-center justify-center border-2 border-dashed border-[var(--pink)] bg-[rgb(var(--accent-rgb)/.12)]">
          <span className="tl-term flex items-center gap-2 text-[17px] text-white"><IconPlus size={16} /> Отпустите — блок встанет новым рядом</span>
        </div>
      );
    }
    if (last) {
      return (
        <div onDragOver={(e) => dnd.overGap(e, index)} className={`mt-[22px] flex h-24 items-center justify-center border-2 border-dashed ${dnd.drag ? 'border-[var(--line-2)] text-pearl/75' : 'border-[var(--line)] text-[var(--muted-2)]'}`}>
          <span className="tl-term flex items-center gap-2 text-[17px]">
            <IconPlus size={16} /> {rows.length ? 'Перетащите сюда блок — он встанет новым рядом над стеной' : 'Страница пуста — перетащите сюда блок из палитры'}
          </span>
        </div>
      );
    }
    // обычный зазор между рядами — та же высота, что на странице; при перетаскивании ловит бросок
    return <div onDragOver={(e) => dnd.overGap(e, index)} className="h-[22px]" />;
  };

  const tool = 'grid h-7 w-7 place-items-center text-[var(--muted)] hover:text-white disabled:opacity-30';

  return (
    <div {...dnd.canvasProps}>
      <div className="flex flex-wrap items-start gap-[22px]">
      <div className="min-w-0 flex-[999_1_620px]">
      {rows.map((row, r) => (
        <div key={row.join('|')}>
          {r > 0 && gap(r)}
          {r === 0 && dnd.target?.kind === 'row' && dnd.target.index === 0 && gap(0)}
          <div className={`group/row relative flex flex-wrap items-start gap-[22px] ${dnd.fullRow === r ? 'outline-2 outline-offset-4 outline-dashed outline-red-400/80' : ''}`}>
            {/* зона над первым рядом — чтобы можно было вставить ряд в самое начало */}
            {r === 0 && <div onDragOver={(e) => dnd.overGap(e, 0)} className="absolute inset-x-0 -top-[22px] h-[22px]" />}

            {row.map((id, c) => {
              const meta = PROFILE_BLOCKS[id];
              const { before, after } = dnd.marker(r, c, row.length);
              return (
                <div
                  key={id}
                  draggable
                  onDragStart={(e) => dnd.startDrag(e, id)}
                  onDragEnd={dnd.endDrag}
                  onDragOver={(e) => dnd.overCell(e, r, c)}
                  className={`lb-cell group/cell relative min-w-0 flex-[1_1_340px] cursor-grab active:cursor-grabbing ${dnd.drag === id ? 'opacity-35' : ''}`}
                >
                  <div className="lb-content pointer-events-none select-none">{blocks[id]}</div>
                  <div className="lb-empty hidden min-h-[130px] flex-col items-center justify-center gap-1 border border-dashed border-[var(--line-2)] bg-[rgba(15,10,23,.6)] p-4 text-center">
                    <span className="tl-head text-[11px] font-bold uppercase tracking-[.14em] text-pearl/80">{meta.title}</span>
                    <span className="tl-term text-[15px] tl-muted">Сейчас здесь пусто — гости этот блок не увидят</span>
                  </div>

                  {/* рамка и панель блока при наведении */}
                  <div aria-hidden className="pointer-events-none absolute inset-0 border-2 border-transparent transition-colors group-hover/cell:border-[rgb(var(--accent-rgb)/.75)]" />
                  <div className="absolute left-2 top-2 z-10 flex items-center gap-1 border border-[var(--line-2)] bg-[rgba(8,5,15,.92)] py-0.5 pl-1.5 pr-0.5 opacity-0 shadow-[0_4px_14px_rgba(0,0,0,.5)] transition-opacity group-hover/cell:opacity-100 focus-within:opacity-100">
                    <IconGripVertical size={14} className="text-[var(--muted)]" aria-hidden />
                    <span className="tl-head mr-1 text-[10px] font-bold uppercase tracking-[.12em] text-white">{meta.title}</span>
                    {row.length > 1 && (
                      <>
                        <button type="button" onClick={() => moveInRow(r, c, c - 1)} disabled={c === 0} className={tool} aria-label={`«${meta.title}» левее`}><IconArrowLeft size={14} /></button>
                        <button type="button" onClick={() => moveInRow(r, c, c + 1)} disabled={c === row.length - 1} className={tool} aria-label={`«${meta.title}» правее`}><IconArrowRight size={14} /></button>
                      </>
                    )}
                    <button type="button" onClick={() => moveRow(r, r - 1)} disabled={r === 0} className={tool} aria-label="Ряд выше" title="Поднять ряд"><IconArrowUp size={14} /></button>
                    <button type="button" onClick={() => moveRow(r, r + 1)} disabled={r === rows.length - 1} className={tool} aria-label="Ряд ниже" title="Опустить ряд"><IconArrowDown size={14} /></button>
                    <button type="button" onClick={() => commit(removeBlock(rows, id))} className={tool} aria-label={`Убрать «${meta.title}» со страницы`} title="Убрать в палитру"><IconX size={14} /></button>
                  </div>

                  {before && <span aria-hidden className="pointer-events-none absolute -left-[13px] inset-y-0 z-20 w-1 bg-[var(--pink)] shadow-[0_0_14px_var(--pink)]" />}
                  {after && <span aria-hidden className="pointer-events-none absolute -right-[13px] inset-y-0 z-20 w-1 bg-[var(--pink)] shadow-[0_0_14px_var(--pink)]" />}
                </div>
              );
            })}
          </div>
          {dnd.fullRow === r && <p className="tl-term mt-2 text-[15px] text-red-300">В ряду уже {MAX_PER_ROW} блока — поставьте блок новым рядом.</p>}
        </div>
      ))}
      {gap(rows.length, true)}
      </div>

      {/* правая панель: как на странице, но закреплена — блоки сюда не ставятся и её не меняют */}
      {panel && (
        <aside className="relative min-w-0 flex-[1_1_380px] cursor-not-allowed" title="Правая панель профиля — не редактируется в конструкторе">
          <div className="pointer-events-none flex select-none flex-col gap-[22px] opacity-70">{panel}</div>
          <div className="absolute left-2 top-2 z-10 flex items-center gap-1.5 border border-[var(--line-2)] bg-[rgba(8,5,15,.92)] px-2 py-1">
            <IconLock size={13} className="text-[var(--muted)]" aria-hidden />
            <span className="tl-head text-[10px] font-bold uppercase tracking-[.12em] text-pearl/85">Панель профиля · закреплена</span>
          </div>
        </aside>
      )}
      </div>

      {/* стена: всегда последняя, во всю ширину; сюда ничего не ставится и её саму не двигают */}
      {pinned && (
        <div className="relative mt-[22px] cursor-not-allowed" title="Стена всегда внизу страницы">
          <div className="pointer-events-none select-none opacity-70">{pinned}</div>
          <div className="absolute left-2 top-2 z-10 flex items-center gap-1.5 border border-[var(--line-2)] bg-[rgba(8,5,15,.92)] px-2 py-1">
            <IconLock size={13} className="text-[var(--muted)]" aria-hidden />
            <span className="tl-head text-[10px] font-bold uppercase tracking-[.12em] text-pearl/85">Стена · всегда внизу</span>
          </div>
        </div>
      )}
    </div>
  );
}
