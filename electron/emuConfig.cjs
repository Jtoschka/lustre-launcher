// emuConfig.cjs — эмуляторы Steam семейства Goldberg (Goldberg, GSE / gbe-fork) и их настройки
// для достижений.
//
// Достижения такой эмулятор сохраняет (%AppData%\GSE Saves\<appid>\achievements.json), только если:
//   1) версия умеет достижения — у Goldberg 2019 года и старше этого нет (в коде dll нет строки
//      «achievements.json»), и он молча ничего не записывает;
//   2) рядом с dll в steam_settings\ лежит achievements.json со списком достижений игры —
//      неизвестные ему достижения эмулятор не учитывает. Многие репаки кладут эмулятор без списка;
//   3) известен appid (steam_settings\steam_appid.txt или steam_appid.txt рядом) — по нему папка
//      сохранений.
// Здесь: определить, что за эмулятор стоит в игре, и дописать недостающие файлы из списка
// достижений, который лаунчер получает с сервера. Существующие файлы не перезаписываются.
const fs = require('node:fs')
const path = require('node:path')
const { isCrackDirName } = require('./crackApply.cjs')

const STEAM_API_RE = /^steam_api(64)?\.dll$/i
const MAX_SCAN_DEPTH = 9
const MAX_ENTRIES = 20000
const MAX_DLL_BYTES = 64 * 1024 * 1024

/**
 * steam_api*.dll в папке (рекурсивно, как у проверки кряка). Вложенные папки кряков и фиксов
 * (MiSideFix, Crack, RUNE…) пропускаются: это запас из раздачи, игра их файлы не использует —
 * иначе GSE из MiSideFix выглядел бы как эмулятор самой игры.
 */
function findSteamApis(dir) {
  const out = []
  const stack = [{ dir, depth: 0 }]
  let seen = 0
  while (stack.length && seen < MAX_ENTRIES) {
    const cur = stack.pop()
    let items
    try { items = fs.readdirSync(cur.dir, { withFileTypes: true }) } catch { continue }
    for (const it of items) {
      seen++
      const full = path.join(cur.dir, it.name)
      if (it.isDirectory()) {
        if (it.name !== '.lustre-original' && !isCrackDirName(it.name) && cur.depth < MAX_SCAN_DEPTH) stack.push({ dir: full, depth: cur.depth + 1 })
      } else if (STEAM_API_RE.test(it.name)) {
        out.push(full)
      }
    }
  }
  return out
}

/**
 * Что за эмулятор в dll: { kind: 'gse' | 'goldberg' | null, achievements: bool }.
 * gse — gbe-fork (пишет в «GSE Saves»), goldberg — исходный Goldberg; null — не эмулятор этого
 * семейства (оригинал Valve, CODEX, RUNE…). achievements — версия умеет сохранять достижения.
 */
function emulatorInfo(dllPath) {
  let buf
  try {
    if (fs.statSync(dllPath).size > MAX_DLL_BYTES) return { kind: null, achievements: false }
    buf = fs.readFileSync(dllPath)
  } catch {
    return { kind: null, achievements: false }
  }
  const has = (s) => buf.includes(Buffer.from(s, 'latin1'))
  const kind = has('GSE Saves') || has('gbe_') ? 'gse' : has('Goldberg') ? 'goldberg' : null
  return { kind, achievements: !!kind && has('achievements.json') }
}

/** Эмуляторы Goldberg в игре: [{ dll, kind, achievements }] */
function scanGame(gameDir) {
  if (!gameDir) return []
  return findSteamApis(gameDir)
    .map((dll) => ({ dll, ...emulatorInfo(dll) }))
    .filter((e) => e.kind)
}

/** В игре стоит Goldberg, который не сохраняет достижения (его стоит заменить на фикс из раздачи) */
function hasOutdatedGoldberg(gameDir) {
  const emus = scanGame(gameDir)
  return emus.length > 0 && emus.every((e) => !e.achievements)
}

/** В папке (кряк / фикс из раздачи) есть эмулятор Goldberg, который умеет достижения */
function dirHasAchievementEmu(dir) {
  return findSteamApis(dir).some((dll) => emulatorInfo(dll).achievements)
}

/** Список достижений с сервера → achievements.json в формате Goldberg / GSE */
function toEmuAchievements(list) {
  return (list || [])
    .filter((a) => a && a.name)
    .map((a) => ({
      name: String(a.name),
      displayName: String(a.display_name || a.displayName || a.name),
      description: String(a.description || ''),
      hidden: a.hidden ? 1 : 0,
      icon: String(a.icon || ''),
      icon_gray: String(a.icon_gray || a.iconGray || ''),
    }))
}

function writeIfMissing(file, content) {
  if (fs.existsSync(file)) return false
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content, 'utf8')
  return true
}

/**
 * Дописать настройки достижений всем эмуляторам Goldberg/GSE в игре, которые умеют достижения:
 * steam_settings\achievements.json (если его нет) и steam_settings\steam_appid.txt (если appid
 * нигде не указан). Итог: { written: [пути], skipped: причина | '' }.
 */
function prepareAchievements(gameDir, appId, list) {
  const id = String(Number(appId) || '')
  const achievements = toEmuAchievements(list)
  if (!gameDir || !id) return { written: [], skipped: 'нет папки игры или appid' }
  const emus = scanGame(gameDir)
  if (emus.length === 0) return { written: [], skipped: 'в игре нет эмулятора Goldberg / GSE' }
  const capable = emus.filter((e) => e.achievements)
  if (capable.length === 0) return { written: [], skipped: 'эмулятор в игре не умеет сохранять достижения' }

  const written = []
  for (const { dll } of capable) {
    const dir = path.dirname(dll)
    const settings = path.join(dir, 'steam_settings')
    if (achievements.length && writeIfMissing(path.join(settings, 'achievements.json'), JSON.stringify(achievements, null, 2))) {
      written.push(path.join(settings, 'achievements.json'))
    }
    // appid: в steam_settings или рядом с dll — Goldberg смотрит в оба места
    const known = [path.join(settings, 'steam_appid.txt'), path.join(dir, 'steam_appid.txt')].some((f) => fs.existsSync(f))
    if (!known && writeIfMissing(path.join(settings, 'steam_appid.txt'), id)) written.push(path.join(settings, 'steam_appid.txt'))
  }
  return { written, skipped: '' }
}

module.exports = { emulatorInfo, scanGame, hasOutdatedGoldberg, dirHasAchievementEmu, toEmuAchievements, prepareAchievements }
