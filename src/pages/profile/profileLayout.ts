// Раскладка страницы профиля, которую игрок собирает сам в конструкторе (Настройки профиля →
// «Страница профиля»): страница — это ряды, в ряду от одного до трёх блоков, ширина делится поровну.
// Блоки, которых нет ни в одном ряду, скрыты.
// Хранится на сервере строкой JSON в profile.profile_layout (controllers/profile_layout.go):
//   {"v":2,"rows":[["games"],["about","dna"]]}
// «Друзья» и «Значки» в конструкторе нет — они есть только в стандартном виде, в боковой колонке.
// «Стена» в раскладку не входит: она всегда последняя на странице, во всю ширину, и не двигается.
// Пусто — стандартный вид с боковой колонкой. Старый формат (список блоков с size full/half)
// читается и переводится в ряды.

export type BlockId =
  | 'games' | 'heatmap' | 'pro' | 'achievements' | 'showcases' | 'favorites' | 'collections'
  | 'feed' | 'about' | 'dna';

export type Rows = BlockId[][];

/** Сколько блоков помещается в один ряд */
export const MAX_PER_ROW = 3;

/** Блоки профиля: название и пояснение для конструктора */
export const PROFILE_BLOCKS: Record<BlockId, { title: string; hint: string; note?: string }> = {
  games: { title: 'Игры', hint: 'Любимая игра и топ недели' },
  heatmap: { title: 'Активность', hint: 'Плитки игровых дней за 16 недель' },
  pro: { title: 'Pro-витрина', hint: 'Часы, топ недели, редкие достижения', note: 'только с Lustre Pro' },
  achievements: { title: 'Достижения', hint: 'Редчайшие достижения и прогресс' },
  showcases: { title: 'Витрины', hint: 'Витрины, которые вы настроили' },
  favorites: { title: 'Избранное', hint: 'Топ любимых игр', note: 'видно только вам' },
  collections: { title: 'Коллекции', hint: 'Подборки игр' },
  feed: { title: 'Лента', hint: 'Последние действия' },
  about: { title: 'О себе', hint: 'Описание и уровень' },
  dna: { title: 'ДНК игрока', hint: 'Любимые жанры по времени' },
};

/** Стандартный порядок: сначала основная колонка, потом боковая */
export const DEFAULT_ORDER: BlockId[] = [
  'games', 'heatmap', 'pro', 'achievements', 'showcases', 'favorites', 'collections', 'feed',
  'about', 'dna',
];

export const MAIN_BLOCKS: BlockId[] = DEFAULT_ORDER.slice(0, 8);
export const SIDE_BLOCKS: BlockId[] = DEFAULT_ORDER.slice(8);

/** Стартовая раскладка конструктора — близко к стандартному виду: основные блоки по одному, боковые по два */
export function defaultRows(): Rows {
  const rows: Rows = MAIN_BLOCKS.map((id) => [id]);
  for (let i = 0; i < SIDE_BLOCKS.length; i += 2) rows.push(SIDE_BLOCKS.slice(i, i + 2));
  return rows;
}

const isBlock = (id: unknown): id is BlockId => typeof id === 'string' && id in PROFILE_BLOCKS;

/** Раскладка из профиля; null — своей нет (стандартный вид) */
export function parseLayout(raw?: string | null): Rows | null {
  if (!raw) return null;
  let data: unknown;
  try { data = JSON.parse(raw); } catch { return null; }
  const seen = new Set<BlockId>();
  const take = (id: unknown) => {
    if (!isBlock(id) || seen.has(id)) return false;
    seen.add(id);
    return true;
  };

  let rows: Rows = [];
  if (data && typeof data === 'object' && !Array.isArray(data) && Array.isArray((data as { rows?: unknown }).rows)) {
    for (const r of (data as { rows: unknown[] }).rows) {
      if (!Array.isArray(r)) continue;
      const row = r.filter(take).slice(0, MAX_PER_ROW) as BlockId[];
      if (row.length) rows.push(row);
    }
    return rows; // в новом формате пустой список — «все блоки скрыты», а не стандартный вид
  } else if (Array.isArray(data)) {
    // старый формат: [{id, size: 'full'|'half', hidden}] — половинки подряд встают в один ряд
    let pendingHalf: BlockId | null = null;
    for (const it of data as { id?: unknown; size?: unknown; hidden?: unknown }[]) {
      if (!it || it.hidden || !take(it.id)) continue;
      const id = it.id as BlockId;
      if (it.size === 'half') {
        if (pendingHalf) { rows.push([pendingHalf, id]); pendingHalf = null; } else pendingHalf = id;
      } else {
        if (pendingHalf) { rows.push([pendingHalf]); pendingHalf = null; }
        rows.push([id]);
      }
    }
    if (pendingHalf) rows.push([pendingHalf]);
  } else {
    return null;
  }
  rows = rows.filter((r) => r.length);
  return rows.length ? rows : null;
}

export function serializeLayout(rows: Rows | null): string {
  if (!rows) return '';
  return JSON.stringify({ v: 2, rows: rows.map((r) => r.slice(0, MAX_PER_ROW)).filter((r) => r.length) });
}

/** Куда поставить блок: новым рядом перед рядом `index` или в ряд `row` на позицию `col` */
export type DropTarget = { kind: 'row'; index: number } | { kind: 'cell'; row: number; col: number };

/** Переставить блок (или добавить из палитры) — возвращает новые ряды; пустые ряды убираются */
export function placeBlock(rows: Rows, id: BlockId, t: DropTarget): Rows {
  // сначала «вынимаем» блок, оставляя дырку, — чтобы индексы цели не сдвинулись
  const next: (BlockId | null)[][] = rows.map((r) => r.map((x) => (x === id ? null : x)));
  if (t.kind === 'row') next.splice(Math.max(0, Math.min(t.index, next.length)), 0, [id]);
  else if (next[t.row]) next[t.row].splice(t.col, 0, id);
  return next.map((r) => r.filter((x): x is BlockId => !!x)).filter((r) => r.length);
}

/** Убрать блок со страницы (вернуть в палитру) */
export function removeBlock(rows: Rows, id: BlockId): Rows {
  return rows.map((r) => r.filter((x) => x !== id)).filter((r) => r.length);
}

/** Поместится ли блок `id` в ряд `row` (сам блок, если уже стоит в этом ряду, не считается) */
export function rowHasRoom(rows: Rows, row: number, id: BlockId): boolean {
  const r = rows[row];
  return !!r && r.filter((x) => x !== id).length < MAX_PER_ROW;
}
