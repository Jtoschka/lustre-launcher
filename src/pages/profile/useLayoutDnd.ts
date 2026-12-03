import { useState, type DragEvent } from 'react';
import { placeBlock, removeBlock, rowHasRoom, type BlockId, type DropTarget, type Rows } from './profileLayout';

const sameTarget = (a: DropTarget | null, b: DropTarget | null) =>
  a === b || (!!a && !!b && a.kind === b.kind && (a.kind === 'row'
    ? a.index === (b as typeof a).index
    : a.row === (b as typeof a).row && a.col === (b as typeof a).col));

/**
 * Перетаскивание блоков в конструкторе страницы профиля.
 * Между рядами — новый ряд; на блок — слева или справа от него (по половине, на которую навели);
 * в палитру — убрать со страницы. Ряд вмещает до MAX_PER_ROW блоков.
 */
export function useLayoutDnd(rows: Rows, commit: (next: Rows) => void) {
  const [drag, setDrag] = useState<BlockId | null>(null);
  const [target, setTarget] = useState<DropTarget | null>(null);
  const [fullRow, setFullRow] = useState<number | null>(null);
  const [overPalette, setOverPalette] = useState(false);

  const aim = (t: DropTarget | null) => setTarget((cur) => (sameTarget(cur, t) ? cur : t));
  const reset = () => { setDrag(null); setTarget(null); setFullRow(null); setOverPalette(false); };

  const startDrag = (e: DragEvent, id: BlockId) => {
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', id);
    setDrag(id);
  };

  const overCell = (e: DragEvent<HTMLElement>, r: number, c: number) => {
    if (!drag) return;
    if (!rowHasRoom(rows, r, drag)) {
      // ряд заполнен — бросить нельзя (без preventDefault браузер покажет запрет)
      setFullRow(r);
      aim(null);
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    setFullRow(null);
    const rect = e.currentTarget.getBoundingClientRect();
    aim({ kind: 'cell', row: r, col: e.clientX < rect.left + rect.width / 2 ? c : c + 1 });
  };

  const overGap = (e: DragEvent, index: number) => {
    if (!drag) return;
    e.preventDefault();
    e.stopPropagation();
    setFullRow(null);
    aim({ kind: 'row', index });
  };

  /** обработчики холста: бросок и уход курсора за его пределы */
  const canvasProps = {
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      if (drag && target) commit(placeBlock(rows, drag, target));
      reset();
    },
    onDragLeave: (e: DragEvent<HTMLElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node)) { aim(null); setFullRow(null); }
    },
  };

  /** обработчики палитры: бросок блока со страницы убирает его */
  const paletteProps = {
    onDragOver: (e: DragEvent) => {
      if (drag && rows.some((r) => r.includes(drag))) { e.preventDefault(); setOverPalette(true); aim(null); }
    },
    onDragLeave: (e: DragEvent<HTMLElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node)) setOverPalette(false);
    },
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      if (drag) commit(removeBlock(rows, drag));
      reset();
    },
  };

  /** показать полоску вставки слева/справа от блока (r, c) */
  const marker = (r: number, c: number, rowLen: number) => ({
    before: target?.kind === 'cell' && target.row === r && target.col === c,
    after: target?.kind === 'cell' && target.row === r && c === rowLen - 1 && target.col === rowLen,
  });

  return { drag, target, fullRow, overPalette, startDrag, endDrag: reset, overCell, overGap, canvasProps, paletteProps, marker };
}

export type LayoutDnd = ReturnType<typeof useLayoutDnd>;
