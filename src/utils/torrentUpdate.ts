// Обновления игр, скачанных торрентом. Когда администратор заменяет раздачу игры в каталоге
// (новый репак, новая версия), меняется её info-hash. Лаунчер запоминает хэш скачанной раздачи
// и, если в каталоге его больше нет, предлагает обновиться: новая версия скачивается и ставится,
// сохранения перед этим уходят в облако (у Pro), а старая версия удаляется, только когда новая
// встала. Сохранения в папке самой игры при этом не теряются: тогда старую папку лаунчер не
// трогает и спрашивает игрока.

import api from '../api';
import { cloudSavesAvailable, findSaveFolder, gameMeta, getCloudSaves, uploadSaves } from '../api/cloudSaves';
import { nativeNotify } from './nativeNotify';
import { showUninstallResult } from './uninstallResult';
import type { InstalledGame } from '../pages/market/types';
import { newerInChain, orderNewestFirst } from './sourceVersions';

type Source = {
  id?: number; kind?: string; label?: string; magnet_uri?: string; size?: string;
  origin_url?: string; origin_key?: string; origin_title?: string; origin_version?: string; released_at?: string | null;
};
type GameLike = { ID: number; title?: string; sources?: Source[]; magnet_uri?: string };
type InstalledLike = { id?: string; exePath: string | null; installedAt?: number; installPath?: string };

const HASH_KEY = 'lustre_torrent_hashes'; // { [catalogId]: { h, label, at }[] } — скачанные раздачи
const UPD_KEY = 'lustre_torrent_update'; // { [catalogId]: { oldId, hash, at } } — обновление в процессе
const SKIP_KEY = 'lustre_torrent_update_skip'; // { [catalogId]: hash } — «не сейчас»
const NOTIFIED_KEY = 'lustre_torrent_update_notified'; // { [catalogId]: hash } — уведомление показано
const UPDATE_TTL = 14 * 24 * 3600_000;

type HashRec = { h: string; label: string; at: number };
type UpdRec = { oldId: string; hash: string; at: number };

function read<T>(key: string): Record<string, T> {
  try {
    const v = JSON.parse(localStorage.getItem(key) || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch { return {}; }
}
function write(key: string, v: unknown) {
  try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* ignore */ }
}

/** info-hash из magnet-ссылки (hex или base32), в нижнем регистре; '' — не magnet */
export function btih(magnet?: string): string {
  const m = /xt=urn:btih:([a-z0-9]{32,40})/i.exec(magnet || '');
  return m ? m[1].toLowerCase() : '';
}

function torrentSources(game: GameLike): Source[] {
  const list = (game.sources || []).filter((s) => (s.kind || 'torrent') === 'torrent' && btih(s.magnet_uri));
  if (!list.length && btih(game.magnet_uri)) return [{ kind: 'torrent', magnet_uri: game.magnet_uri, label: '' }];
  return list;
}

/** Скачивание раздачи началось — запоминаем её хэш (по нему потом узнаем об обновлении) */
export function rememberTorrentDownload(catalogId: number, magnet: string, label = '') {
  const h = btih(magnet);
  if (!(catalogId > 0) || !h) return;
  const all = read<HashRec[]>(HASH_KEY);
  const list = (all[catalogId] || []).filter((r) => r.at > Date.now() - 2 * 365 * 24 * 3600_000).slice(-4);
  all[catalogId] = [...list, { h, label, at: Date.now() }];
  write(HASH_KEY, all);
}

/** Хэш раздачи, из которой поставлена установленная копия: последняя скачанная до установки */
function installedHash(catalogId: number, installedAt: number): string {
  const list = read<HashRec[]>(HASH_KEY)[catalogId] || [];
  let best: HashRec | null = null;
  for (const r of list) if (r.at <= installedAt && (!best || r.at > best.at)) best = r;
  return best?.h || '';
}

export type TorrentUpdateOffer = { source: Source; hash: string; label: string; version: string };

/**
 * Обновилась ли раздача установленной игры: хэша, из которого её поставили, в каталоге больше нет,
 * или рядом появилась более свежая версия той же раздачи (сервер добавляет её сам, не убирая
 * прежнюю, — controllers/game_source_autoupdate.go). Для игр, поставленных до того, как лаунчер
 * начал запоминать хэши, обновление не определить.
 */
export function torrentUpdateOffer(game: GameLike | null, installed: InstalledLike | null): TorrentUpdateOffer | null {
  if (!game || !installed?.exePath) return null;
  const current = installedHash(game.ID, installed.installedAt || 0);
  if (!current) return null;
  const sources = torrentSources(game);
  if (!sources.length) return null;
  const installedFrom = sources.find((s) => btih(s.magnet_uri) === current);
  // раздача на месте — обновление, только если вышла новая версия именно её; иначе — самая свежая из всех
  const source = installedFrom ? newerInChain(sources, installedFrom) : orderNewestFirst(sources).list[0];
  if (!source) return null;
  const hash = btih(source.magnet_uri);
  if (read<string>(SKIP_KEY)[game.ID] === hash) return null;
  return { source, hash, label: source.label || '', version: source.origin_version || '' };
}

/** «Не сейчас»: про эту раздачу больше не напоминать */
export function dismissTorrentUpdate(catalogId: number, hash: string) {
  const all = read<string>(SKIP_KEY);
  all[catalogId] = hash;
  write(SKIP_KEY, all);
}

/**
 * Перед обновлением: у Pro — свежие сохранения в облако (страховка на случай, если новая версия
 * их не подхватит). Ошибка не мешает обновлению.
 */
export async function backupBeforeUpdate(catalogId: number, installPath: string): Promise<void> {
  if (!cloudSavesAvailable()) return;
  try {
    const info = await getCloudSaves(catalogId);
    if (!info.enabled) return;
    const meta = await gameMeta(catalogId);
    const { best } = await findSaveFolder(catalogId, { ...meta, gameDir: installPath });
    if (best && best.files > 0) await uploadSaves(catalogId, best, installPath);
  } catch (e) {
    console.warn('[update] сохранения перед обновлением:', e);
  }
}

/** Началось обновление: после установки новой версии старая удалится */
export function markTorrentUpdate(catalogId: number, oldId: string, hash: string) {
  const all = read<UpdRec>(UPD_KEY);
  all[catalogId] = { oldId, hash, at: Date.now() };
  write(UPD_KEY, all);
}

type Dlg = {
  confirm: (o: { title: string; message: string; confirmText?: string; cancelText?: string; danger?: boolean }) => Promise<boolean>;
  alert: (o: { title?: string; message: string }) => Promise<void>;
};

const inside = (dir: string, root: string) => {
  const norm = (p: string) => p.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
  return !!dir && !!root && (norm(dir) + '\\').startsWith(norm(root) + '\\');
};

/**
 * Установка закончилась: если это было обновление раздачи — удалить старую версию.
 * Если сохранения лежат в папке старой версии, сначала спрашиваем: их нужно перенести.
 */
export async function finishTorrentUpdate(res: { id?: string; catalogId?: number; installPath?: string } | null, dlg: Dlg, electron: any): Promise<boolean> {
  const cid = Number(res?.catalogId) || 0;
  if (!res?.id || !cid) return false;
  const all = read<UpdRec>(UPD_KEY);
  const upd = all[cid];
  if (!upd) return false;
  delete all[cid];
  write(UPD_KEY, all);
  if (upd.oldId === res.id || upd.at < Date.now() - UPDATE_TTL) return false;
  const list: InstalledGame[] = (await electron?.installedGames?.().catch(() => [])) || [];
  const old = list.find((g) => g.id === upd.oldId);
  if (!old?.installPath) return false;

  let savesInside = false;
  try {
    const meta = await gameMeta(cid);
    const { best } = await findSaveFolder(cid, { ...meta, gameDir: old.installPath });
    savesInside = !!best && (best.dirs?.length ? best.dirs : [best.dir]).some((d) => inside(d, old.installPath));
  } catch { /* не нашли — считаем, что сохранения вне папки игры */ }

  if (savesInside) {
    const ok = await dlg.confirm({
      title: 'Обновление установлено',
      message: `Новая версия встала${res.installPath ? ` в «${res.installPath}»` : ''}. Сохранения этой игры лежат в папке старой версии («${old.installPath}») — ` +
        'перенесите их в новую папку, а потом удалите старую версию.',
      confirmText: 'Удалить старую',
      cancelText: 'Оставить пока',
      danger: true,
    });
    if (!ok) return false;
  }
  const done = await showUninstallResult(await electron?.uninstallGame?.(old.id), dlg, old.id, electron);
  if (done && !savesInside) {
    nativeNotify({ title: 'Игра обновлена', body: `Новая версия установлена, старая удалена. Сохранения на месте.`, kind: 'game' });
  }
  return done;
}

// ---------- фоновая проверка ----------

type VersionsResponse = Record<string, { title: string; sources: Source[]; magnet_uri?: string }>;

/**
 * Проверить обновления установленных игр и уведомить о новых (один раз на раздачу).
 * Возвращает id игр каталога с доступным обновлением — для значков в библиотеке.
 */
export async function checkInstalledUpdates(electron: any): Promise<number[]> {
  const list: InstalledGame[] = (await electron?.installedGames?.().catch(() => [])) || [];
  const tracked = list.filter((g: any) => Number(g.catalogId) > 0 && g.exePath && installedHash(Number(g.catalogId), g.installedAt || 0));
  if (!tracked.length) return [];
  const ids = [...new Set(tracked.map((g: any) => Number(g.catalogId)))];
  const { data } = await api.get<VersionsResponse>('/games/sources-brief', { params: { ids: ids.join(',') } });
  const notified = read<string>(NOTIFIED_KEY);
  const found: number[] = [];
  for (const g of tracked as any[]) {
    const cid = Number(g.catalogId);
    const game = data?.[cid];
    if (!game) continue;
    const offer = torrentUpdateOffer({ ID: cid, title: game.title, sources: game.sources, magnet_uri: game.magnet_uri }, g);
    if (!offer) continue;
    found.push(cid);
    if (notified[cid] === offer.hash) continue;
    notified[cid] = offer.hash;
    nativeNotify({
      title: `Обновление: ${game.title}`,
      body: `Вышла новая версия${offer.version ? ` ${offer.version}` : ''}. Откройте игру в библиотеке — обновление в одну кнопку.`,
      tag: `lh-update-${cid}`,
      kind: 'game',
    });
  }
  write(NOTIFIED_KEY, notified);
  return found;
}
