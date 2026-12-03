// Обновления игр с itch.io. Бэкенд раз в несколько часов узнаёт актуальную версию игры по имени
// файла на itch (game.itch_sync.version). Лаунчер запоминает, какую версию скачал, и, когда
// на itch выходит новее, предлагает обновиться: новая версия ставится рядом, а старую после
// установки предлагается удалить.

import type { GameItchSync, InstalledGame } from '../pages/market/types';
import { showUninstallResult } from './uninstallResult';

type GameLike = { ID: number; sources?: { kind?: string; url?: string }[]; itch_sync?: GameItchSync };
type InstalledLike = { exePath: string | null; installedAt?: number };

const VER_KEY = 'lustre_itch_versions'; // { [catalogId]: { v, file, at }[] } — скачанные версии
const UPD_KEY = 'lustre_itch_update'; // { [catalogId]: { oldId, to, at } } — обновление в процессе
const SKIP_KEY = 'lustre_itch_update_skip'; // { [catalogId]: version } — «не сейчас»
const UPDATE_TTL = 7 * 24 * 3600_000;

type VerRec = { v: string; file: string; at: number };
type UpdRec = { oldId: string; to: string; at: number };

function read<T>(key: string): Record<string, T> {
  try {
    const v = JSON.parse(localStorage.getItem(key) || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch { return {}; }
}
function write(key: string, v: unknown) {
  try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* ignore */ }
}

// Номер версии в имени файла: «RoF-CatFemboy-0.2.2-public.zip» → 0.2.2, «Snapshot V0.9975.zip» → 0.9975
// (то же правило, что у бэкенда)
const VERSION_RE = /(?:^|[^a-z0-9])v?(\d+(?:\.\d+){1,3}[a-z]?)(?![a-z0-9])/i;

export function versionFromFilename(name: string): string {
  return VERSION_RE.exec(name || '')?.[1] || '';
}

/** >0 — a новее b */
export function compareVersions(a: string, b: string): number {
  const parse = (s: string) => {
    const m = /^(\d+(?:\.\d+)*)([a-z]?)$/i.exec(s.trim());
    if (!m) return null;
    return { nums: m[1].split('.').map(Number), suffix: m[2].toLowerCase() };
  };
  const pa = parse(a), pb = parse(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < Math.max(pa.nums.length, pb.nums.length); i++) {
    const d = (pa.nums[i] || 0) - (pb.nums[i] || 0);
    if (d) return d;
  }
  return pa.suffix.localeCompare(pb.suffix);
}

export function isItchSource(s: { kind?: string; url?: string }) {
  return s.kind === 'itch' || (s.kind !== 'torrent' && /itch\.io/i.test(s.url || ''));
}

/** Скачивание файла itch.io началось — запоминаем его версию */
export function rememberItchDownload(catalogId: number, filename: string) {
  const v = versionFromFilename(filename);
  if (!(catalogId > 0) || !v) return;
  const all = read<VerRec[]>(VER_KEY);
  const list = (all[catalogId] || []).filter((r) => r.at > Date.now() - 365 * 24 * 3600_000).slice(-4);
  all[catalogId] = [...list, { v, file: filename, at: Date.now() }];
  write(VER_KEY, all);
}

/** Версия установленной копии: последняя скачанная до её установки */
export function installedItchVersion(catalogId: number, installedAt: number): string {
  const list = read<VerRec[]>(VER_KEY)[catalogId] || [];
  let best: VerRec | null = null;
  for (const r of list) if (r.at <= installedAt && (!best || r.at > best.at)) best = r;
  return best?.v || '';
}

export type ItchUpdateOffer = {
  latest: string;
  /** установленная версия, если лаунчер её знает */
  current: string;
  /** когда обновилась страница на itch.io */
  updatedAt: string | null;
};

/** Есть ли для установленной игры новая версия на itch.io */
export function itchUpdateOffer(game: GameLike | null, installed: InstalledLike | null): ItchUpdateOffer | null {
  const sync = game?.itch_sync;
  if (!game || !installed?.exePath || !sync?.version) return null;
  if (!(game.sources || []).some(isItchSource)) return null;
  if (read<string>(SKIP_KEY)[game.ID] === sync.version) return null;
  const current = installedItchVersion(game.ID, installed.installedAt || 0);
  if (current) {
    return compareVersions(sync.version, current) > 0 ? { latest: sync.version, current, updatedAt: sync.page_updated_at } : null;
  }
  // Игра поставлена до того, как лаунчер начал запоминать версии: ориентируемся на дату
  // обновления страницы itch.io (с запасом сутки — дата бывает у источника в другом поясе)
  const updated = sync.page_updated_at ? new Date(sync.page_updated_at).getTime() : 0;
  if (updated && installed.installedAt && updated > installed.installedAt + 24 * 3600_000) {
    return { latest: sync.version, current: '', updatedAt: sync.page_updated_at };
  }
  return null;
}

/** «Не сейчас»: про эту версию больше не напоминать */
export function dismissItchUpdate(catalogId: number, version: string) {
  const all = read<string>(SKIP_KEY);
  all[catalogId] = version;
  write(SKIP_KEY, all);
}

/** Началось обновление: после установки новой версии предложим удалить старую */
export function markItchUpdate(catalogId: number, oldId: string, to: string) {
  const all = read<UpdRec>(UPD_KEY);
  all[catalogId] = { oldId, to, at: Date.now() };
  write(UPD_KEY, all);
}

type Dlg = {
  confirm: (o: { title: string; message: string; confirmText?: string; cancelText?: string; danger?: boolean }) => Promise<boolean>;
  alert: (o: { title?: string; message: string }) => Promise<void>;
};

/** Установка закончилась: если это было обновление — спросить, удалить ли старую версию */
export async function finishItchUpdate(res: { id?: string; catalogId?: number; installPath?: string } | null, dlg: Dlg, electron: any): Promise<boolean> {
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
  if (!old) return false;
  const ok = await dlg.confirm({
    title: 'Обновление установлено',
    message: `Версия ${upd.to} установлена${res.installPath ? ` в «${res.installPath}»` : ''}. Удалить старую версию из «${old.installPath}»? ` +
      'Если игра хранит сохранения в своей папке, перенесите их в новую папку до удаления.',
    confirmText: 'Удалить старую',
    cancelText: 'Оставить',
    danger: true,
  });
  if (!ok) return false;
  return showUninstallResult(await electron?.uninstallGame?.(old.id), dlg, old.id, electron);
}
