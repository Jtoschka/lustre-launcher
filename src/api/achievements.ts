import api from './index';
import { nativeNotify } from '../utils/nativeNotify';

// Достижения игр Steam. Список и редкость — с сервера (он берёт их из Steam), открытые —
// из файлов эмулятора Steam в репаке: их читает лаунчер (electron/achievements.cjs)
// и отправляет на сервер. Во время игры лаунчер следит за файлом и показывает уведомление.

export type Achievement = {
  name: string;
  display_name: string;
  description: string;
  icon: string;
  icon_gray: string;
  hidden: boolean;
  /** доля игроков Steam, открывших достижение, % */
  global_percent: number;
  unlocked_at: string | null;
};

export type GameAchievements = {
  app_id: number;
  total: number;
  unlocked_count: number;
  achievements: Achievement[];
};

export type UserAchievementsSummary = {
  total: number;
  games_perfect: number;
  games: { app_id: number; game_id: number; title: string; cover: string; unlocked: number; total: number; last_at: string }[];
  recent: { game_id: number; title: string; name: string; display_name: string; description: string; icon: string; global_percent: number; unlocked_at: string }[];
  /** редчайшие открытые достижения (по доле игроков Steam) */
  rarest?: UserAchievementsSummary['recent'];
};

type LocalUnlock = { name: string; unlocked_at: number };

/**
 * Сборка установленной игры, которая не пишет достижения Steam (см. achievementsBuild в main.js):
 * 'gog' — GOG-версия, 'no-steam' — другая сборка без Steam API; null — всё в порядке или неизвестно.
 */
export type LocalBuild = 'gog' | 'no-steam' | null;

export async function getGameAchievements(gameId: number): Promise<GameAchievements> {
  return (await api.get(`/games/${gameId}/achievements`)).data;
}

export async function getUserAchievements(userId: number): Promise<UserAchievementsSummary> {
  return (await api.get(`/users/${userId}/achievements`)).data;
}

/** Отправить открытые достижения; ответ — новые (их ещё не было на сервере) */
export async function syncAchievements(gameId: number, unlocked: LocalUnlock[]): Promise<{ new: Achievement[]; unlocked_count: number; total: number }> {
  return (await api.post('/achievements/sync', { game_id: gameId, unlocked })).data;
}

const electron = () => (window as any).electron;

// SmartSteamEmu хранит вместо имени достижения CRC32 его api-имени: лаунчер отдаёт такие
// как «crc32:<8 hex>», а здесь они сопоставляются со списком достижений игры с сервера.
const CRC_PREFIX = 'crc32:';
let crcTable: Uint32Array | null = null;

function crc32(text: string): string {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (const byte of new TextEncoder().encode(text)) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return ((crc ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0');
}

/** Заменить «crc32:…» на настоящие имена; несопоставленные отбрасываются */
async function resolveCrcNames(gameId: number, unlocked: LocalUnlock[]): Promise<LocalUnlock[]> {
  if (!unlocked.some((u) => u.name.startsWith(CRC_PREFIX))) return unlocked;
  const byCrc = new Map<string, string>();
  try {
    for (const { name } of (await getGameAchievements(gameId)).achievements) {
      // регистр api-имени у эмулятора может не совпадать со схемой Steam
      for (const variant of [name, name.toUpperCase(), name.toLowerCase()]) {
        const hex = crc32(variant);
        if (!byCrc.has(hex)) byCrc.set(hex, name);
      }
    }
  } catch { /* нет списка — отправим только обычные имена */ }
  return unlocked
    .map((u) => (u.name.startsWith(CRC_PREFIX) ? { ...u, name: byCrc.get(u.name.slice(CRC_PREFIX.length)) || '' } : u))
    .filter((u) => u.name);
}

/** Уведомление об открытых достижениях (в игре — в оверлее поверх игры) */
export function notifyAchievements(list: Achievement[], gameTitle = '') {
  const shown = list.slice(0, 3);
  for (const a of shown) {
    nativeNotify({
      title: `Достижение: ${a.display_name || a.name}`,
      body: a.description || gameTitle,
      icon: a.icon,
      kind: 'achievement',
      category: 'achievements',
      tag: `ach-${a.name}`,
    });
  }
  if (list.length > shown.length) {
    nativeNotify({ title: `И ещё ${list.length - shown.length} достиж.`, body: gameTitle, kind: 'achievement', category: 'achievements' });
  }
}

/**
 * Прочитать открытые достижения установленной игры с диска и отправить на сервер.
 * installedId — id игры в реестре лаунчера: к нему привязывается appid, чтобы следить во время игры.
 * list — список достижений игры с сервера: по нему лаунчер дописывает эмулятору Goldberg / GSE
 * недостающие настройки (steam_settings\achievements.json), без которых тот достижения не сохраняет.
 */
export async function syncLocalAchievements(
  gameId: number,
  appId: number,
  installedId?: string | number | null,
  list?: Achievement[],
): Promise<{ sync: Awaited<ReturnType<typeof syncAchievements>> | null; build: LocalBuild }> {
  const bridge = electron()?.achievements;
  if (!bridge || !appId) return { sync: null, build: null };
  if (installedId != null) await bridge.bind({ id: installedId, appId, catalogId: gameId }).catch(() => false);
  if (installedId != null && list?.length && bridge.prepare) {
    await bridge.prepare({ id: installedId, appId, achievements: list }).catch(() => null);
  }
  const local = await bridge.read({ id: installedId ?? null, appId }).catch(() => null);
  const build: LocalBuild = local?.build === 'gog' || local?.build === 'no-steam' ? local.build : null;
  if (!local?.unlocked?.length) return { sync: null, build };
  const unlocked = await resolveCrcNames(gameId, local.unlocked);
  if (!unlocked.length) return { sync: null, build };
  return { sync: await syncAchievements(gameId, unlocked), build };
}

/** Слушать достижения, открытые во время игры: на сервер и уведомление. Возвращает отписку. */
export function listenAchievementUnlocks(): () => void {
  const bridge = electron()?.achievements;
  if (!bridge?.onUnlocked) return () => {};
  return bridge.onUnlocked(async (e: { catalogId: number; name?: string; unlocked: LocalUnlock[] }) => {
    if (!e?.catalogId || !e.unlocked?.length) return;
    const unlocked = await resolveCrcNames(e.catalogId, e.unlocked);
    if (!unlocked.length) return;
    try {
      const res = await syncAchievements(e.catalogId, unlocked);
      if (res.new?.length) notifyAchievements(res.new, e.name || '');
    } catch {
      // нет сети или не вошли — покажем хотя бы техническое имя, на сервер уйдёт при следующем заходе
      notifyAchievements(unlocked.map((u) => ({ name: u.name, display_name: '', description: '', icon: '', icon_gray: '', hidden: false, global_percent: 0, unlocked_at: null })), e.name || '');
    }
  });
}
