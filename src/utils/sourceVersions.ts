// Версии раздач игры. Раздача, импортированная с трекера, помнит страницу и раздачу на ней (origin_*),
// а released_at — когда эта версия появилась в каталоге. Когда на трекере выходит новая версия,
// сервер добавляет её в игру рядом с прежней (controllers/game_source_autoupdate.go).
// Здесь — какая раздача самая свежая: её ставим первой с пометкой «Новейшая».

export type VersionedSource = {
  id?: number;
  kind?: string;
  magnet_uri?: string;
  origin_url?: string;
  origin_key?: string;
  origin_title?: string;
  origin_version?: string;
  released_at?: string | null;
};

/** «Какая это раздача»: страница трекера и раздача на ней (как sourceChain на сервере); '' — введена вручную */
export function sourceChain(s: VersionedSource): string {
  if (!s.origin_url) return '';
  const id = (s.origin_title || '').trim() || `#${s.origin_key || ''}`;
  return `${s.origin_url}|${id.toLowerCase()}`;
}

const releasedMs = (s: VersionedSource) => {
  const t = s.released_at ? Date.parse(s.released_at) : NaN;
  return Number.isFinite(t) ? t : 0;
};

/**
 * Самая свежая раздача игры — та, что позже всех появилась в каталоге. null — если сравнивать
 * не с чем: раздача одна, у раздач нет дат или самых свежих несколько (добавлены вместе).
 */
export function newestSource<T extends VersionedSource>(sources: T[]): T | null {
  if (sources.length < 2) return null;
  let best: T | null = null;
  let bestMs = 0;
  let tie = false;
  for (const s of sources) {
    const ms = releasedMs(s);
    if (!ms) continue;
    if (ms > bestMs) { best = s; bestMs = ms; tie = false; } else if (ms === bestMs) tie = true;
  }
  if (!best || tie) return null;
  // пометка нужна, только если есть раздачи старше (или без даты — значит, добавлены раньше)
  return sources.some((s) => s !== best && releasedMs(s) < bestMs) ? best : null;
}

/** Раздачи в порядке показа: самая свежая — первой, остальные — как расставил администратор */
export function orderNewestFirst<T extends VersionedSource>(sources: T[]): { list: T[]; newest: T | null } {
  const newest = newestSource(sources);
  if (!newest) return { list: sources, newest: null };
  return { list: [newest, ...sources.filter((s) => s !== newest)], newest };
}

/** Есть ли у раздачи более свежая версия той же раздачи (с той же страницы трекера) */
export function newerInChain<T extends VersionedSource>(sources: T[], current: T): T | null {
  const chain = sourceChain(current);
  if (!chain) return null;
  const cur = releasedMs(current);
  let best: T | null = null;
  for (const s of sources) {
    if (s === current || sourceChain(s) !== chain) continue;
    const ms = releasedMs(s);
    if (ms > cur && (!best || ms > releasedMs(best))) best = s;
  }
  return best;
}
