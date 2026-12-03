const { app, shell } = require('electron')
const { spawn, execFile } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')

const SEVENZIP_CANDIDATES = [
  'C:\\Program Files\\7-Zip\\7z.exe',
  'C:\\Program Files (x86)\\7-Zip\\7z.exe',
]
const UNRAR_CANDIDATES = [
  'C:\\Program Files\\WinRAR\\UnRAR.exe',
  'C:\\Program Files (x86)\\WinRAR\\UnRAR.exe',
]

// В упакованном приложении node_modules лежит внутри app.asar, а запустить
// бинарник оттуда нельзя (spawn → ENOENT: ...\app.asar\node_modules\7zip-bin\...).
// electron-builder распаковывает 7zip-bin в app.asar.unpacked (asarUnpack в
// package.json) — перенаправляем путь на распакованную копию.
function unpackedBin(p) {
  return typeof p === 'string' ? p.replace(/([\\/])app\.asar([\\/])/, '$1app.asar.unpacked$2') : p
}

let bundled7za = null
try { bundled7za = unpackedBin(require('7zip-bin').path7za) } catch {}

// Дополнительные бинарники лежат в vendor/ и кладутся в дистрибутив через
// extraResources — они попадают в resources/vendor как настоящие файлы
// (вне app.asar), поэтому их можно спавнить. В dev — <проект>/vendor.
function vendorCandidates(...parts) {
  const out = []
  if (process.resourcesPath) out.push(path.join(process.resourcesPath, 'vendor', ...parts))
  out.push(path.join(__dirname, '..', 'vendor', ...parts))
  return out
}

function findFirst(paths) {
  for (const p of paths) { try { if (p && fs.existsSync(p)) return p } catch {} }
  return null
}

// Полный 7-Zip, который ставится вместе с лаунчером (resources/vendor/7z). Без 7z.dll он не
// открывает RAR, поэтому считаем его доступным только вместе с ней.
function getBundled7z() {
  const exe = findFirst(vendorCandidates('7z', '7z.exe'))
  return exe && fs.existsSync(path.join(path.dirname(exe), '7z.dll')) ? exe : null
}
function getUnrar() { return findFirst(UNRAR_CANDIDATES) }

// Распаковщики по порядку. Первым — встроенный: его версия известна. Раньше первым брался 7-Zip
// из системы, и старая версия (например, 9.20) не открывала RAR5, а встроенный так и не пробовался.
// Остальные — запасные, если встроенный не справился.
function extractorsFor(isRar) {
  const list = []
  const add = (kind, bin) => { if (bin && !list.some((x) => x.bin === bin)) list.push({ kind, bin }) }
  add('7z', getBundled7z())
  if (isRar) add('unrar', getUnrar())
  add('7z', findFirst(SEVENZIP_CANDIDATES))
  // 7za из 7zip-bin не умеет RAR
  if (!isRar) add('7z', findFirst([bundled7za]))
  return list
}

const INSTALLER_NAME_RE = /^(setup|install|installer|autorun|redist)([ _\-.]?\d+)?\.(exe|msi|bat|cmd)$/i
// quicksfv/md5/sfv — утилиты проверки файлов репака (FitGirl кладёт MD5/QuickSFV.EXE рядом с setup.exe)
// _BE.exe / _EAC.exe — запуск через античит (BattlEye, EasyAntiCheat): без лаунчера издателя не работает
// (GTA5_Enhanced_BE.exe → «запустите через Rockstar Games Launcher»)
const EXE_EXCLUDE_RE = /_be\.exe$|_eac\.exe$|^beservice|battleye|easyanticheat|eac_launcher|start_protected_game|unins|setup|install|redist|directx|dxsetup|dxweb|vcredist|dotnet|crash|handler|unrar|winrar|7-?zip|7za|readme|autoupdate|unity|unarc|inno|quicksfv|sfv|md5|checksum|verify/i
const AUX_LAUNCHER_RE = /multiplayer|online.?fix|freetp|steamfix|coop.?launcher/i
const VOLUME_RE =/^(.*?)(\.part\d+\.rar|\.\d{3}|\.r\d{2})$/i
// .iso — образ диска: 7-Zip распаковывает его как архив (ISO 9660 / UDF)
const ARCHIVE_FILE_RE = /\.(zip|7z|rar|iso|\d{3}|r\d{2})$/i
const ISO_FILE_RE = /\.iso$/i

function walk(dir, depth, out, maxDepth) {
  let entries = []
  try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return out }
  for (const e of entries) {
    const full = path.join(dir, e.name)
    if (e.isDirectory()) {
      out.dirs.push({ path: full, depth })
      if (depth < maxDepth) walk(full, depth + 1, out, maxDepth)
    } else if (e.isFile()) {
      let size = 0
      try { size = fs.statSync(full).size } catch {}
      out.files.push({ path: full, name: e.name, depth, size })
    }
  }
  return out
}

function volNumber(vol) {
  if (!vol) return 0
  let m = vol.match(/\.part0*(\d+)\.rar$/i)
  if (m) return parseInt(m[1], 10)
  m = vol.match(/\.(\d{3})$/)
  if (m) return parseInt(m[1], 10)
  m = vol.match(/\.r(\d{2})$/i)
  if (m) return parseInt(m[1], 10) + 1
  return 999
}

function pickFirstPart(parts) {
  return parts.slice().sort((a, b) => volNumber(a.vol) - volNumber(b.vol))[0]?.file
}

// Имя архива, к которому относится том: «Game.part2.rar» и «Game.r00» — части «Game.rar»,
// «Game.7z.001» — часть «Game.7z». null — файл не архив.
function archiveGroupOf(name) {
  if (!ARCHIVE_FILE_RE.test(name)) return null
  const m = name.match(VOLUME_RE)
  if (!m) return /\.(zip|7z|rar|iso)$/i.test(name) ? { base: name, vol: '' } : null
  const vol = m[2]
  if (/^\.part\d+\.rar$/i.test(vol) || /^\.r\d{2}$/i.test(vol)) return { base: m[1] + '.rar', vol }
  return /\.(zip|7z|rar)$/i.test(m[1]) ? { base: m[1], vol } : null
}

// --- Ранжирование исполняемых файлов (порт game-executable-ranking.ts из Hydra) ---

const REDIST_DIRECTORIES = new Set([
  '_commonredist', 'commonredist', 'steamworks shared', 'redist', 'redists',
  '_redist', 'directx', 'dotnet', 'dotnetfx', 'vcredist', 'openal', 'physx',
  'prerequisites', 'prereq',
])

const REDIST_FILE_PATTERN =
  /^(vcredist|vc_redist|dotnetfx|dxsetup|dxwebsetup|directx|oalinst|xnafx|physx|ue[345]prereqsetup|ue3redist)/

const SHARED_INSTALLER_PATTERN =
  /^(uplayinstaller|pbsvc|pbsetup|setup_battleye|beservice|social-club-setup|easyanticheat|dauservicesetup)/

const SHARED_RUNTIME_FILES = new Set([
  'unitycrashhandler32.exe', 'unitycrashhandler64.exe', 'crashreportclient.exe',
  'crashpad_handler.exe', 'unrealcefsubprocess.exe', 'epicwebhelper.exe',
  'start_protected_game.exe', 'javaw.exe', 'java.exe', 'dotnet.exe', 'setup.exe',
])

const toSegments = (value) =>
  String(value).toLowerCase().split(/[\\/]/).filter(Boolean)

const basenameOf = (relativePath) => toSegments(relativePath).at(-1)

const isRedistributablePath = (relativePath) => {
  const segments = toSegments(relativePath)
  const basename = segments.pop() ?? ''
  return (
    REDIST_FILE_PATTERN.test(basename) ||
    SHARED_INSTALLER_PATTERN.test(basename) ||
    SHARED_RUNTIME_FILES.has(basename) ||
    segments.some((segment) => REDIST_DIRECTORIES.has(segment))
  )
}

const countBasenames = (relativeFilePaths) => {
  const counts = new Map()
  for (const filePath of relativeFilePaths) {
    const basename = basenameOf(filePath)
    if (basename) counts.set(basename, (counts.get(basename) ?? 0) + 1)
  }
  return counts
}

const directoryOf = (relativePath) => {
  const segments = toSegments(relativePath)
  return segments.slice(0, -1).join('/')
}

const countUnsharedSiblings = (relativePath, relativeFilePaths, basenameCounts) => {
  const directory = directoryOf(relativePath)
  return relativeFilePaths.filter((filePath) => {
    if (directoryOf(filePath) !== directory) return false
    const basename = basenameOf(filePath)
    return !!basename && basenameCounts.get(basename) === 1
  }).length
}

// --- Запускалки .bat / .cmd ---
// Часть сборок запускается не exe, а скриптом: «Запустить Start.bat (из папки Launcher)», порты и
// эмуляторы, «start_sp23.bat (для запуска кампании)». Скрипт выбирается файлом запуска, только
// если он называется как запускалка и либо сам запускает exe из папки игры, либо exe игры нет вовсе.
const LAUNCH_SCRIPT_RE = /^(start|launch|play|run|запуск)([ _\-.][^\\/]*)?\.(bat|cmd)$/i
// скрипты-утилиты: сервер, настройки, установка, починка
const SCRIPT_EXCLUDE_RE = /server|editor|tool|config|setup|install|unins|redist|fix|crack|update|patch|bench|clean|regist|unblock|firewall|admin|tweak|log/i
const LAUNCH_SCRIPT_MAX_DEPTH = 3
const LAUNCH_SCRIPT_MAX_BYTES = 64 * 1024

/** Это скрипт-запускалка игры (по имени) */
function isLaunchScript(file) {
  const base = path.basename(String(file || ''))
  return LAUNCH_SCRIPT_RE.test(base) && !SCRIPT_EXCLUDE_RE.test(base.replace(/\.(bat|cmd)$/i, ''))
}

/** Можно ли запускать файл как игру: exe игры или скрипт-запускалка */
function isLaunchTarget(file) {
  return isGameExe(file) || isLaunchScript(file)
}

/**
 * Скрипт-запускалка, которую стоит предпочесть exe: среди файлов папки (rels — пути от корня).
 * hasExe — нашёлся ли exe игры; если да, скрипт берётся, только когда сам упоминает exe из папки.
 */
function pickLaunchScript(folderPath, rels, hasExe) {
  const exeNames = new Set(rels.filter((r) => /\.exe$/i.test(r)).map((r) => path.basename(r).toLowerCase()))
  const order = (r) => {
    const base = path.basename(r).toLowerCase()
    const prefix = ['start', 'launch', 'play', 'run', 'запуск'].findIndex((p) => base.startsWith(p))
    return [toSegments(r).length, prefix < 0 ? 9 : prefix, base.length]
  }
  const scripts = rels
    .filter((r) => toSegments(r).length <= LAUNCH_SCRIPT_MAX_DEPTH && isLaunchScript(r))
    .sort((a, b) => {
      const x = order(a), y = order(b)
      return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || a.localeCompare(b)
    })
  if (!hasExe && scripts.length) return path.join(folderPath, scripts[0])
  const read = (r) => {
    try {
      const full = path.join(folderPath, r)
      if (fs.statSync(full).size > LAUNCH_SCRIPT_MAX_BYTES) return ''
      // %~dp0 / %~dp1 — «папка этого скрипта»: «"%~dp0game.exe"» → «"game.exe"»
      return fs.readFileSync(full, 'latin1').toLowerCase().replace(/%~[a-z]*\d/g, '')
    } catch { return '' }
  }
  // все скрипты папки (и вспомогательные): кто какой exe или скрипт упоминает
  const allScripts = rels.filter((r) => /\.(bat|cmd)$/i.test(r) && toSegments(r).length <= LAUNCH_SCRIPT_MAX_DEPTH + 1)
  const mentions = new Map(allScripts.map((r) => [path.basename(r).toLowerCase(), read(r).match(/[^\s"'\\/=%]+\.(exe|bat|cmd)\b/g) || []]))
  // скрипт запускает программу из папки игры — сам или через другой скрипт (Start.bat → Play.cmd → exe)
  const runsGameExe = (name, depth = 0) => {
    if (depth > 3) return false
    return (mentions.get(name) || []).some((n) =>
      /\.exe$/.test(n) ? exeNames.has(n) : n !== name && runsGameExe(n, depth + 1))
  }
  for (const r of scripts) {
    if (runsGameExe(path.basename(r).toLowerCase())) return path.join(folderPath, r)
  }
  return null
}

// exe для игровых консолей (сборки Xbox Series / GDK, PlayStation): на Windows сами не запускаются —
// «game_scarlett_master.exe» рядом с образом системы консоли gameos.xvd
const CONSOLE_EXE_RE = /_scarlett|scarlett_|_xbox|xbox_|_xsx\b|_ps[45]\b|gamecore/i
function isConsoleExe(rel, rels) {
  if (CONSOLE_EXE_RE.test(path.basename(rel))) return true
  const dir = path.dirname(rel).toLowerCase()
  return rels.some((r) => /\.xvd$/i.test(r) && path.dirname(r).toLowerCase() === dir)
}

// Лучший exe в папке игры: выкидываем redist/сервисные, предпочитаем exe
// с токенами названия игры в имени, затем по числу "уникальных соседей" и глубине.
// Если сборка запускается скриптом (Start.bat, запускающий exe из папки), — он.
function rankGameExecutable(folderPath, title) {
  try {
    const tree = walk(folderPath, 0, { files: [], dirs: [] }, 6)
    const allRels = tree.files.map(f => path.relative(folderPath, f.path))
    const exe = rankGameExe(folderPath, title, tree)
    return pickLaunchScript(folderPath, allRels, !!exe) || exe
  } catch { return null }
}

// 32-битная сборка по имени файла (NFS14_x86.exe, Game-x32.exe, game32bit.exe, Game_Win32.exe)
// или папке (x86/, bin32/, win32/, Binaries/Win32/)
const EXE_32BIT_NAME_RE = /(?:^|[_\-. ])(?:x86|x32|32bit|32-bit|win32)(?=\.exe$)|_x86/i
const EXE_32BIT_DIR_RE = /^(?:x86|x32|bin32|win32|32bit|binaries32)$/i
function is32BitExePath(rel) {
  const parts = toSegments(rel)
  const base = parts[parts.length - 1] || ''
  return EXE_32BIT_NAME_RE.test(base) || parts.slice(0, -1).some((p) => EXE_32BIT_DIR_RE.test(p))
}

// Утилиты выбора языка и настроек рядом с игрой (GTAVLanguageSelect.exe, «Language Tool» в
// портативке GTA V, LangChanger.exe, Settings.exe): сохраняют выбор и закрываются, поэтому при
// запуске такой утилиты вместо игры меню языка появляется снова и снова
const EXE_TOOL_RE = /lang(?:uage)?[ _\-.]?(?:select|selector|tool|changer|change|switch|setup|patch)|language|^lang[ _\-.]|settings|configurator|config[ _\-.]?tool|^config\.exe$/i
// Файлы запуска, которые разработчик или раздача указывает явно: GTA V стартует через PlayGTAV.exe
const KNOWN_LAUNCH_EXE = new Set(['playgtav.exe'])

function rankGameExe(folderPath, title, tree) {
  try {
    const titleTokens = new Set(
      String(title || '').toLowerCase().split(/[^a-z0-9а-яё]+/).filter(t => t.length >= 3)
    )
    const rels = tree.files.map(f => path.relative(folderPath, f.path))
    const candidates = rels.filter(r => {
      const base = path.basename(r)
      return /\.exe$/i.test(base) && !INSTALLER_NAME_RE.test(base) &&
        !EXE_EXCLUDE_RE.test(base) && !isRedistributablePath(r) && !isConsoleExe(r, rels) &&
        // установщик с «игровым» именем (Rust_2636.exe = Inno Setup) — не игра
        !isInstallerStub(path.join(folderPath, r))
    })
    if (candidates.length === 0) return null
    if (candidates.length === 1) return path.join(folderPath, candidates[0])

    const known = candidates.filter(r => KNOWN_LAUNCH_EXE.has(path.basename(r).toLowerCase()))
      .sort((a, b) => toSegments(a).length - toSegments(b).length)
    if (known.length) return path.join(folderPath, known[0])

    const named = candidates.filter(r => {
      const base = path.basename(r).toLowerCase().replace(/\.exe$/, '')
      const baseTokens = new Set(base.split(/[^a-z0-9а-яё]+/))
      for (const t of titleTokens) if (baseTokens.has(t) || base.includes(t)) return true
      return false
    })
    // утилиты языка/настроек — только если кроме них ничего нет
    const games = (named.length ? named : candidates).filter(r => !EXE_TOOL_RE.test(path.basename(r)))
    const pool = games.length ? games
      : (candidates.filter(r => !EXE_TOOL_RE.test(path.basename(r))).length
        ? candidates.filter(r => !EXE_TOOL_RE.test(path.basename(r)))
        : candidates)
    const counts = countBasenames(rels)
    const scored = pool.map(r => ({
      r,
      s: [
        // запускалки сетевых фиксов (FreeTP, Online-Fix: «RimworldMultiplayerLauncher.exe») — после
        // самой игры: их часто удаляет антивирус, а exe игры запускается и без них
        AUX_LAUNCHER_RE.test(path.basename(r)) ? 1 : 0,
        -countUnsharedSiblings(r, rels, counts),
        toSegments(r).length,
        named.includes(r) ? 0 : 1,
        // при прочих равных — 64-битная сборка: рядом с NFS14.exe лежит NFS14_x86.exe, и по алфавиту
        // («_» раньше «.») выбиралась 32-битная, которая у NFS Rivals падает сразу после запуска
        is32BitExePath(r) ? 1 : 0,
      ],
    }))
    scored.sort((a, b) => a.s[0] - b.s[0] || a.s[1] - b.s[1] || a.s[2] - b.s[2] || a.s[3] - b.s[3] || a.s[4] - b.s[4] || a.r.localeCompare(b.r))
    return path.join(folderPath, scored[0].r)
  } catch { return null }
}

// --- Определение корня игры (порт find-game-root.ts из Hydra) ---

const NESTED_EXECUTABLE_DIRS = new Set([
  'bin', 'bin32', 'bin64', 'binaries', 'win32', 'win64', 'x64', 'x86',
  'game', 'runtime', 'engine',
])

const GAME_ROOT_INDICATORS = new Set([
  'data', 'assets', 'content', 'paks', 'pak', 'resources', 'localization',
  'languages', 'saves', 'mods', 'dlc', 'music', 'sound', 'sounds', 'audio',
  'videos', 'movies', 'cinematics', 'textures', 'shaders', 'configs', 'config',
  'settings', 'plugins', 'native', 'managed', 'mono', 'dotnet', 'engine', 'launcher',
])

const UNITY_DATA_SUFFIX = '_data'

const GAME_DATA_EXTENSIONS = new Set([
  '.pak', '.dat', '.bundle', '.assets', '.forge', '.arc', '.pck', '.vpk',
  '.wad', '.bsa', '.ba2', '.big', '.cpk', '.fsb', '.bank',
])

const MAX_UPWARD_LEVELS = 3

const UNSAFE_ROOTS = new Set([
  'program files', 'program files (x86)', 'users', 'windows', 'system32',
  'appdata', 'programdata', 'steamapps', 'common', 'desktop', 'documents', 'downloads',
])

const GAME_ROOT_FILES = new Set([
  'steam_api.dll', 'steam_api64.dll', 'version.txt', 'readme.txt',
  'eula.txt', 'unins000.exe', 'uninstall.exe',
])

const isUnsafePath = (dirPath) => {
  const parts = String(dirPath).toLowerCase().split(path.sep)
  const lastPart = parts.at(-1) ?? ''
  if (UNSAFE_ROOTS.has(lastPart)) return true
  const parsed = path.parse(dirPath)
  return parsed.dir === parsed.root || dirPath === parsed.root
}

const isNestedExeDir = (dirName) => NESTED_EXECUTABLE_DIRS.has(String(dirName).toLowerCase())

const scoreEntry = (entry) => {
  const nameLower = entry.name.toLowerCase()
  let score = 0
  let hasExecutable = false
  if (entry.isDirectory()) {
    if (GAME_ROOT_INDICATORS.has(nameLower)) score += 2
    if (nameLower.endsWith(UNITY_DATA_SUFFIX)) score += 3
    if (nameLower === 'binaries' || nameLower === 'content') score += 2
  } else if (entry.isFile()) {
    if (nameLower.endsWith('.exe')) { hasExecutable = true; score += 1 }
    if (GAME_DATA_EXTENSIONS.has(path.extname(nameLower))) score += 2
    if (GAME_ROOT_FILES.has(nameLower)) score += 1
  }
  return { score, hasExecutable }
}

const scoreDirectory = (dirPath) => {
  try {
    let totalScore = 0
    let hasExecutable = false
    for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
      const result = scoreEntry(entry)
      totalScore += result.score
      hasExecutable = hasExecutable || result.hasExecutable
    }
    return { path: dirPath, score: totalScore, hasExecutable }
  } catch { return { path: dirPath, score: 0, hasExecutable: false } }
}

// Восходящее сканирование от папки exe: где настоящий корень игры
function findGameRootFromExe(exePath) {
  try {
    const exeDir = path.dirname(exePath)
    if (isUnsafePath(exeDir)) return exeDir

    const candidates = []
    let currentDir = exeDir
    let levelsUp = 0
    while (levelsUp <= MAX_UPWARD_LEVELS) {
      if (isUnsafePath(currentDir)) break
      const score = scoreDirectory(currentDir)
      candidates.push(score)
      const dirName = path.basename(currentDir)
      if (levelsUp === 0 && isNestedExeDir(dirName)) {
        levelsUp++
        currentDir = path.dirname(currentDir)
        continue
      }
      if (score.score >= 3 && score.hasExecutable) break
      const parentDir = path.dirname(currentDir)
      if (parentDir === currentDir) break
      currentDir = parentDir
      levelsUp++
    }
    if (candidates.length === 0) return exeDir

    let best = candidates[0]
    for (const candidate of candidates) {
      const isBetterWithExe =
        candidate.score >= 3 && candidate.hasExecutable &&
        (!best.hasExecutable || candidate.score > best.score)
      const isBetterWithoutExe =
        !best.hasExecutable && candidate.score > best.score
      if (isBetterWithExe || isBetterWithoutExe) best = candidate
    }

    if (best.score < 2) {
      const exeDirName = path.basename(exeDir)
      if (isNestedExeDir(exeDirName)) {
        const parentDir = path.dirname(exeDir)
        if (!isUnsafePath(parentDir)) return parentDir
      }
      return exeDir
    }
    return best.path
  } catch {
    return exePath ? path.dirname(exePath) : null
  }
}

// Самый крупный архив среди файлов: первый том и все тома. Ключ — каталог и имя архива,
// чтобы одноимённые архивы в разных папках не склеивались.
function largestArchive(files) {
  const groups = new Map()
  for (const f of files) {
    const g = archiveGroupOf(f.name)
    if (!g) continue
    const key = path.join(path.dirname(f.path), g.base).toLowerCase()
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push({ file: f, vol: g.vol })
  }
  let best = null
  for (const [, parts] of groups) {
    const total = parts.reduce((s, p) => s + p.file.size, 0)
    const first = pickFirstPart(parts)
    if (first && (!best || total > best.total)) best = { first, total, files: parts.map((p) => p.file) }
  }
  return best
}

const MAX_NESTED_ARCHIVES = 3

// Столько отдельных архивов в подпапках рядом с готовым exe — уже данные игры, а не упаковка
const GAME_DATA_ARCHIVES = 8

// «Архив → архив → папка с игрой»: после распаковки внешнего архива в папке может оказаться
// ещё один, и без его распаковки exe игры не найти. Распаковываем вложенные архивы на месте,
// пока не появится exe или установщик; распакованный архив удаляем, чтобы не занимать место.
// Если exe уже есть, архивы рядом с ним не трогаем: это могут быть данные самой игры.
async function extractNestedArchives(dest, title, { onProgress, beforeExtract } = {}) {
  for (let level = 0; level < MAX_NESTED_ARCHIVES; level++) {
    if (rankGameExecutable(dest, title) || findInstallerIn(dest)) return level
    const inner = largestArchive(walk(dest, 0, { files: [], dirs: [] }, 4).files)
    if (!inner) return level
    if (beforeExtract) await beforeExtract(inner)
    await extractArchive(inner.first.path, path.dirname(inner.first.path), onProgress)
    for (const f of inner.files) await fs.promises.rm(f.path, { force: true }).catch(() => {})
  }
  return MAX_NESTED_ARCHIVES
}

// --- Тихая установка setup.exe ---

// Метки внутри файла: установщик Inno Setup (почти все репаки) и NSIS. Ищем в начале файла,
// там загрузчик и заголовок данных; строки встречаются и в ANSI, и в UTF-16.
const INSTALLER_MARKERS = [
  { type: 'inno', needles: ['Inno Setup Setup Data', 'InnoSetupLdrWindow', 'Inno Setup'] },
  { type: 'nsis', needles: ['Nullsoft Install System', 'NullsoftInst'] },
]
const MARKER_SCAN_BYTES = 8 * 1024 * 1024

function detectInstallerType(file) {
  if (/\.msi$/i.test(file)) return 'msi'
  if (!/\.exe$/i.test(file)) return null
  let buf
  try {
    const fd = fs.openSync(file, 'r')
    try {
      const size = Math.min(fs.fstatSync(fd).size, MARKER_SCAN_BYTES)
      buf = Buffer.alloc(size)
      fs.readSync(fd, buf, 0, size, 0)
    } finally { fs.closeSync(fd) }
  } catch { return null }
  for (const { type, needles } of INSTALLER_MARKERS) {
    for (const n of needles) {
      if (buf.includes(Buffer.from(n, 'latin1')) || buf.includes(Buffer.from(n, 'utf16le'))) return type
    }
  }
  return null
}

// Надёжные признаки установщика внутри exe (а не просто упоминание «Inno Setup» в игре):
// заголовок данных Inno Setup и подпись NSIS. Деинсталлятор unins000.exe отсеивается по имени раньше.
const STUB_MARKERS = ['Inno Setup Setup Data', 'Nullsoft Install System', 'NullsoftInst']
const STUB_SCAN_BYTES = 4 * 1024 * 1024

function isInstallerStub(file) {
  try {
    const fd = fs.openSync(file, 'r')
    try {
      const size = Math.min(fs.fstatSync(fd).size, STUB_SCAN_BYTES)
      const buf = Buffer.alloc(size)
      fs.readSync(fd, buf, 0, size, 0)
      return STUB_MARKERS.some((m) => buf.includes(Buffer.from(m, 'latin1')) || buf.includes(Buffer.from(m, 'utf16le')))
    } finally { fs.closeSync(fd) }
  } catch { return false }
}

// Ключи тихой установки в указанную папку
function silentInstallCommand(file, type, dir) {
  if (type === 'inno') {
    return { exe: file, args: ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/SP-', `/DIR="${dir}"`] }
  }
  // У NSIS путь — последним и без кавычек, даже с пробелами
  if (type === 'nsis') return { exe: file, args: ['/S', `/D=${dir}`] }
  if (type === 'msi') {
    return { exe: 'msiexec.exe', args: ['/i', `"${file}"`, '/qn', '/norestart', `INSTALLDIR="${dir}"`, `TARGETDIR="${dir}"`] }
  }
  return null
}

// Ключ «папка по умолчанию» для мастера установщика. Есть только у Inno Setup и NSIS; null —
// установщик папку не принимает (например, собственные установщики SKIDROW/CODEX на FreeArc:
// ключей командной строки у них нет, игра встаёт в их папку, обычно «C:\Games\<Игра>»).
function wizardDirArgs(type, dir) {
  if (type === 'inno') return [`/DIR="${dir}"`]
  if (type === 'nsis') return [`/D=${dir}`]
  return null
}

// Названия игры для поиска её папки: название из каталога, имя раздачи и оно же без
// группы релиза («Little.Misfortune-SKIDROW» → «Little Misfortune»)
function gameNameVariants(entry) {
  const raw = [entry?.title, entry?.name, String(entry?.name || '').replace(/-[A-Za-z0-9]{3,12}$/, '')]
  return [...new Set(raw.filter(Boolean).map((n) => sanitizeName(n)).filter((n) => n && n !== 'Game'))]
}

// Куда игру мог поставить установщик, не принимающий папку: «<диск>:\Games\<Игра>» на каждом диске
function defaultWizardDirs(entry) {
  const names = gameNameVariants(entry)
  return listDrives().flatMap(({ root }) => names.map((n) => path.join(root, 'Games', n)))
}

// 3010 у MSI — «установлено, нужна перезагрузка»
const silentInstallSucceeded = (type, code) => code === 0 || (type === 'msi' && code === 3010)

// Запуск установщика через ShellExecute: так Windows сама спрашивает права
// администратора, если они нужны. Ждём завершения и возвращаем код выхода.
// Потоки распаковки 7-Zip: половина ядер, но не больше 4 — расход памяти растёт с каждым потоком
const EXTRACT_THREADS = Math.max(1, Math.min(4, Math.floor((os.cpus()?.length || 2) / 2)))

/**
 * Запросит ли установщик права администратора. Почти все репаки — да (requireAdministrator в
 * манифесте, а Inno Setup ещё и сам перезапускает Setup.tmp с правами). Без манифеста Windows
 * повышает права exe с «setup/install» в имени (эвристика обнаружения установщиков).
 */
function installerNeedsAdmin(file, type) {
  if (type === 'msi') return false // msiexec сам поднимает права службы установки
  if (type === 'inno') return true
  let text = ''
  try {
    const fd = fs.openSync(file, 'r')
    try {
      const size = Math.min(fs.fstatSync(fd).size, MARKER_SCAN_BYTES)
      const buf = Buffer.alloc(size)
      fs.readSync(fd, buf, 0, size, 0)
      text = buf.toString('latin1')
    } finally { fs.closeSync(fd) }
  } catch { return true }
  const level = /requestedExecutionLevel\s+level=["'](\w+)/i.exec(text)?.[1]
  if (level) return !/^asInvoker$/i.test(level)
  return /setup|install|update|patch/i.test(path.basename(file))
}

/** Ядра для распаковщиков репака: остальные остаются системе и игроку */
function installerAffinityMask() {
  const n = Math.min(os.cpus()?.length || 2, 63)
  const use = n <= 2 ? n : Math.max(2, n - Math.max(2, Math.floor(n / 3)))
  return (2 ** use) - 1
}

/**
 * Скрипт, который запускает установщик и следит за всем деревом его процессов:
 * - приоритет процессора «ниже обычного»: игры, браузер и лаунчер получают процессор первыми. Самый низкий
 *   (Idle) не годится — установщик получал 3% процессора (Защитник, браузер всегда чем-то заняты),
 *   и Terraria на 780 МБ ставилась больше 10 минут;
 * - часть ядер свободна (маска сродства): xtool и 7-Zip занимали все 12 потоков;
 * Приоритет диска не понижаем: на медленных SSD с ним установка Rust вставала на часы — Windows
 * пропускала вперёд любую другую запись и чтение (раздачи торрента), а распаковщик ждал диск.
 * Итог (код выхода или ошибка) пишется в файл — при запуске с правами администратора
 * вывод процесса недоступен.
 */
function installerWatchScript(cmd, cwd, resultFile) {
  const q = (s) => `'${String(s).replace(/'/g, "''")}'`
  return [
    '$ErrorActionPreference = "Continue"',
    `$result = ${q(resultFile)}`,
    'function Put($s) { [System.IO.File]::WriteAllText($result, $s, [System.Text.Encoding]::UTF8) }',
    'try {',
    '  $i = New-Object System.Diagnostics.ProcessStartInfo',
    // Не Start-Process: он дописывает пробел в конец командной строки, а у NSIS путь стоит последним
    // и без кавычек — пробел попал бы в имя папки
    `  $i.FileName = ${q(cmd.exe)}; $i.Arguments = ${q(cmd.args.join(' '))}; $i.WorkingDirectory = ${q(cwd)}`,
    '  $i.UseShellExecute = $true',
    '  $p = [System.Diagnostics.Process]::Start($i)',
    // установщик запущен (значит, окно прав администратора уже подтвердили): лаунчер сообщает это телефону
    "  Put 'STARTED'",
    '} catch {',
    '  $e = $_.Exception; while ($e.InnerException) { $e = $e.InnerException }',
    "  Put ('FAIL:' + $e.NativeErrorCode + ':' + $e.Message); exit 1",
    '}',
    `$mask = [IntPtr]${installerAffinityMask()}`,
    '$tree = @{}; $tree[$p.Id] = $true; $tuned = @{}',
    'function Tune($proc) {',
    '  try {',
    '    if ($proc.PriorityClass -ne "BelowNormal") { $proc.PriorityClass = "BelowNormal" }',
    '    if (-not $tuned.ContainsKey($proc.Id)) {',
    '      $proc.ProcessorAffinity = $mask',
    '      $tuned[$proc.Id] = $true',
    '    }',
    '  } catch {}',
    '}',
    'Tune $p',
    'while (-not $p.WaitForExit(4000)) {',
    '  Tune $p',
    '  $all = Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId -ErrorAction SilentlyContinue',
    '  do { $added = $false; foreach ($c in $all) { if ($tree.ContainsKey([int]$c.ParentProcessId) -and -not $tree.ContainsKey([int]$c.ProcessId)) { $tree[[int]$c.ProcessId] = $true; $added = $true } } } while ($added)',
    '  foreach ($id in @($tree.Keys)) { if ($id -ne $p.Id) { try { Tune ([System.Diagnostics.Process]::GetProcessById($id)) } catch { $tree.Remove($id) } } }',
    '}',
    "Put ('EXIT:' + $p.ExitCode)",
  ].join('\r\n')
}

/** onStarted — установщик запустился (при правах администратора — после подтверждения UAC) */
function runInstallerSilently(file, type, dir, onStarted) {
  const cmd = silentInstallCommand(file, type, dir)
  if (!cmd) return Promise.resolve({ error: 'неизвестный тип установщика' })
  const stamp = `${process.pid}-${Date.now()}`
  const scriptFile = path.join(os.tmpdir(), `lustre-install-${stamp}.ps1`)
  const resultFile = path.join(os.tmpdir(), `lustre-install-${stamp}.txt`)
  try {
    // BOM: Windows PowerShell 5.1 без него читает кириллицу в путях как ANSI
    fs.writeFileSync(scriptFile, '﻿' + installerWatchScript(cmd, path.dirname(file), resultFile), 'utf8')
  } catch (e) {
    return Promise.resolve({ error: e.message })
  }
  const q = (s) => `'${String(s).replace(/'/g, "''")}'`
  const scriptArgs = `-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File "${scriptFile}"`
  // Установщику нужны права администратора — запускаем с ними сам наблюдающий скрипт (одно окно
  // UAC, как и раньше): из обычного процесса лаунчер не может изменить приоритет повышенных
  // процессов, и распаковщики репаков занимали весь процессор и диск.
  const ps = installerNeedsAdmin(file, type)
    ? [
        'try {',
        '$i = New-Object System.Diagnostics.ProcessStartInfo',
        `$i.FileName = 'powershell.exe'; $i.Arguments = ${q(scriptArgs)}; $i.Verb = 'runas'; $i.UseShellExecute = $true`,
        '$i.WindowStyle = [System.Diagnostics.ProcessWindowStyle]::Hidden',
        '$p = [System.Diagnostics.Process]::Start($i); $p.WaitForExit(); Write-Output "DONE" }',
        // код ошибки Windows: 1223 — пользователь отказал в окне запроса прав
        "catch { $e = $_.Exception; while ($e.InnerException) { $e = $e.InnerException }; Write-Output ('FAIL:' + $e.NativeErrorCode + ':' + $e.Message); exit 1 }",
      ].join('\n')
    : `& powershell.exe ${scriptArgs}; Write-Output "DONE"`
  // ждём файл результата: скрипт пишет в него STARTED сразу после запуска установщика
  const startedTimer = onStarted ? setInterval(() => {
    if (fs.existsSync(resultFile)) { clearInterval(startedTimer); try { onStarted() } catch { /* не критично */ } }
  }, 1000) : null
  return new Promise((resolve) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8\n' + ps], {
      windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
    })
    let out = ''
    child.stdout.on('data', (d) => { out += d.toString() })
    const cleanup = () => {
      fs.promises.rm(scriptFile, { force: true }).catch(() => {})
      fs.promises.rm(resultFile, { force: true }).catch(() => {})
    }
    child.on('error', (e) => { if (startedTimer) clearInterval(startedTimer); cleanup(); resolve({ error: e.message }) })
    child.on('exit', () => {
      if (startedTimer) clearInterval(startedTimer)
      let res = out
      try { res = fs.readFileSync(resultFile, 'utf8').replace(/^﻿/, '') + '\n' + out } catch { /* скрипт не запустился */ }
      cleanup()
      const exit = /EXIT:(-?\d*)/.exec(res)
      if (exit) {
        const code = exit[1] === '' ? null : Number(exit[1])
        resolve({ code, ok: code !== null && silentInstallSucceeded(type, code) })
        return
      }
      const fail = /FAIL:(\d*):(.*)/.exec(res)
      const message = (fail?.[2] || '').trim()
      // Отказ в окне «Разрешить этому приложению вносить изменения?» (ERROR_CANCELLED)
      const cancelled = fail?.[1] === '1223'
      resolve({ error: message || 'установщик не запустился', cancelled })
    })
  })
}

function detectInstall(contentPath) {
  try {
    if (!contentPath || !fs.existsSync(contentPath)) return null
    const st = fs.statSync(contentPath)
    // Одиночный файл-торрент (qb сохраняет его в корень загрузок без папки) —
    // НЕ сканируем родительский каталог, иначе захватим чужие загрузки
    if (!st.isDirectory()) {
      const name = path.basename(contentPath)
      if (ARCHIVE_FILE_RE.test(name)) {
        return { kind: 'archive', root: path.dirname(contentPath), archivePath: contentPath, exePath: null }
      }
      if (INSTALLER_NAME_RE.test(name) || EXE_EXCLUDE_RE.test(name) || /\.msi$/i.test(name) || (/\.exe$/i.test(name) && isInstallerStub(contentPath))) {
        return { kind: 'installer', root: path.dirname(contentPath), installerPath: contentPath }
      }
      return { kind: 'portable', root: path.dirname(contentPath), gameFolder: path.dirname(contentPath), singleFile: contentPath, exePath: contentPath }
    }

    let root = contentPath

    // Готовая игра с небольшим архивом рядом («Crack [RUNE].rar», патч, саундтрек): архив — не игра.
    // Раньше exe искался только на 3 уровня вглубь, а у Unreal он в «Игра/Проект/Binaries/Win64» —
    // лаунчер принимал раздачу за архив, распаковывал 59-мегабайтный кряк как игру и удалял 17 ГБ.
    const deep = walk(root, 0, { files: [], dirs: [] }, 6)
    const deepArchive = largestArchive(deep.files)
    if (deepArchive) {
      const archiveSet = new Set(deepArchive.files.map((f) => f.path))
      const looseSize = deep.files.reduce((s, f) => s + (archiveSet.has(f.path) || ARCHIVE_FILE_RE.test(f.name) ? 0 : f.size), 0)
      const gameExe = rankGameExecutable(root, '')
      // Архивы — данные самой игры, а не упакованная игра: BeamNG.drive хранит машины и карты
      // в content/vehicles/*.zip и content/levels/*.zip (десятки отдельных архивов, 4 ГБ в одном
      // common.zip), и лаунчер распаковывал common.zip вместо установки. Признак — много отдельных
      // архивов в подпапках раздачи; один большой архив рядом с маленьким exe по-прежнему игра.
      const nestedGroups = new Set()
      for (const f of deep.files) {
        const g = path.resolve(path.dirname(f.path)) !== path.resolve(root) && archiveGroupOf(f.name)
        if (g) nestedGroups.add(path.join(path.dirname(f.path), g.base).toLowerCase())
      }
      const gameData = !!gameExe && nestedGroups.size >= GAME_DATA_ARCHIVES
      if (gameExe && (gameData || looseSize > deepArchive.total * 3)) {
        let entries = []
        try { entries = fs.readdirSync(root, { withFileTypes: true }) } catch {}
        const visible = entries.filter(e => e.name !== 'desktop.ini' && !e.name.startsWith('.'))
        const gameFolder = visible.length === 1 && visible[0].isDirectory() ? path.join(root, visible[0].name) : root
        return { kind: 'portable', root, gameFolder, exePath: gameExe }
      }
    }

    const tree = walk(root, 0, { files: [], dirs: [] }, 3)

    const exes = tree.files.filter(f =>
      /\.exe$/i.test(f.name) && !INSTALLER_NAME_RE.test(f.name) && !EXE_EXCLUDE_RE.test(f.name)
    )
    exes.sort((a, b) => (a.depth - b.depth) || (b.size - a.size))

    // Установщик с «игровым» именем: Rust_2636_5.11.2026.exe + части .bin — это Inno Setup, но
    // в имени нет «setup», и лаунчер принимал его за игру. Смотрим внутрь exe в корне раздачи:
    // если все они — установщики, это репак.
    const rootExes = exes.filter((f) => f.depth === 0)
    if (rootExes.length > 0 && rootExes.every((f) => isInstallerStub(f.path))) {
      return { kind: 'installer', root, installerPath: rootExes.sort((a, b) => b.size - a.size)[0].path }
    }

    const exePath = exes[0]?.path || null

    // Установщик в корне раздачи, а exe — только глубже (утилиты, папка «Redist» и т. п.):
    // это репак, а не готовая игра. Иначе лаунчер «ставил» репак как портативную игру с чужим exe.
    const rootInstaller = tree.files
      .filter((f) => f.depth === 0 && (INSTALLER_NAME_RE.test(f.name) || /setup.*\.exe$/i.test(f.name) || /\.msi$/i.test(f.name)))
      .sort((a, b) => b.size - a.size)[0]
    if (rootInstaller && !exes.some((f) => f.depth === 0)) {
      return { kind: 'installer', root, installerPath: rootInstaller.path }
    }

    // В загрузке нет готового exe, но есть установщик (setup.exe, "Game-v2-setup.exe", .msi) —
    // запускаем его для ручной установки пользователем
    if (exes.length === 0) {
      const exeLike = tree.files.filter(f => /\.(exe|msi)$/i.test(f.name))
      exeLike.sort((a, b) => (a.depth - b.depth) || (b.size - a.size))
      if (exeLike[0]) {
        return { kind: 'installer', root, installerPath: exeLike[0].path }
      }
    }

    const best = largestArchive(tree.files)
    if (best) {
      return { kind: 'archive', root, archivePath: best.first.path, exePath }
    }

    let entries = []
    try { entries = fs.readdirSync(root, { withFileTypes: true }) } catch {}
    const visible = entries.filter(e => e.name !== 'desktop.ini' && !e.name.startsWith('.'))
    let gameFolder = root
    if (visible.length === 1 && visible[0].isDirectory()) gameFolder = path.join(root, visible[0].name)

    return { kind: 'portable', root, gameFolder, exePath }
  } catch {
    return null
  }
}

// --- Образы дисков (.iso): подключение встроенными средствами Windows 10/11 ---
// Обычно образ просто распаковывается 7-Zip. Подключение нужно, когда распаковать не вышло или
// установщик требует «настоящий диск» (старые игры проверяют, что запущены с CD/DVD).
// Прав администратора для ISO не нужно.

function runPowerShell(script, timeout = 60000) {
  return new Promise((resolve, reject) => {
    // -EncodedCommand: путь с кириллицей, пробелами и кавычками передаётся без экранирования
    const encoded = Buffer.from(script, 'utf16le').toString('base64')
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { windowsHide: true, timeout }, (err, stdout, stderr) => {
        if (err) reject(new Error(String(stderr || err.message).replace(/\s+/g, ' ').trim().slice(0, 300)))
        else resolve(String(stdout).trim())
      })
  })
}

const psQuote = (s) => "'" + String(s).replace(/'/g, "''") + "'"

/** Подключить образ; возвращает корень диска (например, E:\\) */
async function mountIso(isoPath) {
  const p = psQuote(path.resolve(isoPath))
  // qBittorrent создаёт файлы «разреженными», а такой образ Windows не подключает
  // («файл образа диска повреждён») — снимаем флаг, содержимое файла это не меняет.
  const out = await runPowerShell([
    "$ErrorActionPreference = 'Stop'",
    `& fsutil sparse setflag ${p} 0 2>$null | Out-Null`,
    `$img = Get-DiskImage -ImagePath ${p}`,
    `if (-not $img.Attached) { Mount-DiskImage -ImagePath ${p} -StorageType ISO | Out-Null }`,
    '$letter = $null',
    `for ($i = 0; $i -lt 20 -and -not $letter; $i++) { $letter = (Get-DiskImage -ImagePath ${p} | Get-Volume).DriveLetter; if (-not $letter) { Start-Sleep -Milliseconds 300 } }`,
    '$letter',
  ].join('; '))
  const letter = out.split(/\r?\n/).map((x) => x.trim()).filter(Boolean).pop() || ''
  if (!/^[A-Za-z]$/.test(letter)) throw new Error('Windows не назначил образу букву диска')
  return letter.toUpperCase() + ':\\'
}

/** Отключить образ (ошибки не важны: мог быть уже отключён вручную) */
function dismountIso(isoPath) {
  return runPowerShell(`Dismount-DiskImage -ImagePath ${psQuote(path.resolve(isoPath))} | Out-Null`, 30000).catch(() => {})
}

// Пароли защищённых репак-архивов (как в Hydra game-files-manager.ts)
const ARCHIVE_PASSWORDS = ['', 'online-fix.me', 'steamrip.com']

function extractArchive(archivePath, destDir, onProgress) {
  const lower = String(archivePath).toLowerCase()
  const isRar = /\.rar$/.test(lower) || /\.r\d{2}$/.test(lower) || /\.part\d+\.rar$/.test(lower)

  const tools = extractorsFor(isRar)
  if (tools.length === 0) {
    return Promise.reject(new Error('встроенный распаковщик 7-Zip не найден. Переустановите лаунчер'))
  }

  try { fs.mkdirSync(destDir, { recursive: true }) } catch (e) { return Promise.reject(e) }

  // Одна попытка распаковки конкретным распаковщиком (с паролем или без).
  // stdin закрыт: если распаковщик запросит пароль — получит EOF и вернёт ошибку вместо зависания
  const attempt = (bin, args) => new Promise((resolve, reject) => {
    const child = spawn(bin, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    // пониженный приоритет: распаковка многогигабайтного архива не должна подвешивать систему
    try { if (child.pid) os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL) } catch { /* нет прав */ }
    let buf = ''
    let settled = false
    const settle = (fn, arg) => { if (!settled) { settled = true; fn(arg) } }

    child.stdout.on('data', (d) => {
      buf += d.toString()
      if (buf.length > 65536) buf = buf.slice(-8192)
      const matches = [...buf.matchAll(/(\d{1,3})\s*%/g)]
      if (matches.length && onProgress) {
        const pct = parseInt(matches[matches.length - 1][1], 10)
        if (pct >= 0 && pct <= 100) onProgress(pct)
      }
    })
    child.stderr.on('data', (d) => { buf += d.toString() })
    child.on('error', (e) => settle(reject, e))
    child.on('exit', (code) => settle(resolve, code))
    child.on('close', (code) => settle(resolve, code))
  })

  // Перебираем распаковщики и пароли: неудачная попытка (код > 1 — неверный пароль/CRC/формат) —
  // следующий пароль, затем следующий распаковщик
  return (async () => {
    let lastError = null
    for (const tool of tools) {
      for (const password of ARCHIVE_PASSWORDS) {
        const args = tool.kind === 'unrar'
          ? ['x', '-y', '-o+', ...(password ? ['-p' + password] : ['-p-']), archivePath, destDir + path.sep]
          // -mmt: меньше потоков — меньше памяти (у 7-Zip она растёт с числом потоков распаковки)
          : ['x', '-y', '-bso0', '-bsp1', `-mmt${EXTRACT_THREADS}`, ...(password ? ['-p' + password] : []), '-o' + destDir, archivePath]
        let code
        try {
          code = await attempt(tool.bin, args)
        } catch (err) {
          // распаковщик не запустился (удалён, заблокирован антивирусом) — пробуем следующий
          lastError = err
          break
        }
        if (code === 0 || code === 1) return
        lastError = new Error(`архив повреждён, скачан не полностью или защищён неизвестным паролем (код ${code})`)
      }
    }
    throw lastError || new Error('Не удалось распаковать архив')
  })()
}

const samePath = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase()
const isInside = (child, parent) => {
  const rel = path.relative(path.resolve(parent), path.resolve(child))
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel)
}

// Папка без единого файла (только пустые подпапки)
function isEmptyTree(p) {
  try {
    if (!fs.statSync(p).isDirectory()) return false
    return fs.readdirSync(p).every((n) => isEmptyTree(path.join(p, n)))
  } catch { return false }
}

/** Размер папки в байтах; limit — можно остановиться, как только размер его превысил */
function treeBytes(dir, limit = Infinity) {
  let total = 0
  const stack = [dir]
  while (stack.length && total <= limit) {
    const cur = stack.pop()
    let items
    try { items = fs.readdirSync(cur, { withFileTypes: true }) } catch { continue }
    for (const it of items) {
      const p = path.join(cur, it.name)
      if (it.isDirectory()) stack.push(p)
      else if (it.isFile()) { try { total += fs.statSync(p).size } catch { /* пропал */ } }
    }
  }
  return total
}

// Поднимает найденный корень игры (findGameRootFromExe) в dest целиком: «dest/Repack/Game/…» → «dest/…».
// Раньше на уровень dest вытаскивалась папка самого exe, и у игр Unreal exe из Binaries/Win64
// оказывался рядом с Content — игра переставала запускаться. Возвращает true, если структура изменилась.
function hoistGameRoot(dest, gameRoot) {
  try {
    if (!gameRoot || samePath(dest, gameRoot) || !isInside(gameRoot, dest)) return false
    // «Корень» меньше соседней папки — значит, это не игра в лишней обёртке, а сборка из нескольких
    // частей: «Launcher» (10 МБ, запускалка) рядом с «Game» (208 ГБ). Поднять запускалку и убрать
    // игру в _extras — сломать запуск: скрипты ссылаются на соседние папки по относительным путям.
    const top = path.relative(dest, gameRoot).split(/[\\/]/)[0]
    const rootSize = treeBytes(gameRoot)
    for (const n of fs.readdirSync(dest)) {
      if (n.toLowerCase() === top.toLowerCase()) continue
      const p = path.join(dest, n)
      if (fs.statSync(p).isDirectory() && treeBytes(p, rootSize) > rootSize) return false
    }
    // Переносим через временное имя: внутри корня игры может быть папка с тем же именем, что и он сам
    const staging = uniqueDest(path.join(dest, '.lustre-hoist'))
    fs.renameSync(gameRoot, staging)
    // Всё, что лежало в dest рядом с корнем игры (readme, папки репака), убираем в отдельную папку;
    // опустевшие папки-обёртки просто удаляем
    const leftovers = fs.readdirSync(dest).filter((n) => !samePath(path.join(dest, n), staging))
      .filter((n) => {
        const p = path.join(dest, n)
        if (!isEmptyTree(p)) return true
        fs.rmSync(p, { recursive: true, force: true })
        return false
      })
    if (leftovers.length) {
      const extras = uniqueDest(path.join(staging, '_extras'))
      fs.mkdirSync(extras, { recursive: true })
      for (const n of leftovers) fs.renameSync(path.join(dest, n), path.join(extras, n))
    }
    for (const n of fs.readdirSync(staging)) fs.renameSync(path.join(staging, n), path.join(dest, n))
    fs.rmSync(staging, { recursive: true, force: true })
    return true
  } catch {
    return false
  }
}

// Установщик внутри распакованного архива: репаки часто упакованы целиком, вместе с setup.exe
function findInstallerIn(folder) {
  const tree = walk(folder, 0, { files: [], dirs: [] }, 3)
  const found = tree.files
    .filter((f) => {
      if (!(INSTALLER_NAME_RE.test(f.name) || /setup.*\.exe$/i.test(f.name) || /\.msi$/i.test(f.name))) return false
      // setup.exe сам по себе в списке «общих» файлов, поэтому отсеиваем только папки и файлы redist
      const segments = toSegments(path.relative(folder, f.path))
      const base = segments.pop() ?? ''
      return !REDIST_FILE_PATTERN.test(base) && !segments.some((s) => REDIST_DIRECTORIES.has(s))
    })
    .sort((a, b) => (a.depth - b.depth) || (b.size - a.size))
  return found[0]?.path || null
}

// Папки, которые лаунчер не удаляет ни при каких условиях
function isProtectedPath(target, extraProtected = []) {
  if (!target) return true
  const resolved = path.resolve(target)
  if (samePath(resolved, path.parse(resolved).root)) return true
  if (isUnsafePath(resolved)) return true
  const home = os.homedir()
  const named = ['desktop', 'documents', 'downloads', 'music', 'pictures', 'videos', 'home', 'appData', 'userData', 'temp']
    .map((n) => { try { return app.getPath(n) } catch { return '' } })
  const all = [home, process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.SystemRoot, ...named, ...extraProtected].filter(Boolean)
  // Сама защищённая папка и всё, что выше неё (например, весь диск или профиль)
  return all.some((p) => samePath(resolved, p) || isInside(p, resolved))
}

// Свободное место на томе, где лежит путь (или ближайшая существующая папка выше)
function freeSpace(target) {
  let p = path.resolve(target)
  while (!fs.existsSync(p)) {
    const up = path.dirname(p)
    if (up === p) return null
    p = up
  }
  try {
    const s = fs.statfsSync(p)
    return Number(s.bavail) * Number(s.bsize)
  } catch { return null }
}

async function pathSize(target) {
  let st
  try { st = await fs.promises.stat(target) } catch { return 0 }
  if (st.isFile()) return st.size
  let total = 0
  const stack = [target]
  while (stack.length) {
    const cur = stack.pop()
    let entries = []
    try { entries = await fs.promises.readdir(cur, { withFileTypes: true }) } catch { continue }
    for (const e of entries) {
      const p = path.join(cur, e.name)
      if (e.isDirectory()) stack.push(p)
      else if (e.isFile()) { try { total += (await fs.promises.stat(p)).size } catch {} }
    }
  }
  return total
}

const sameVolume = (a, b) => path.parse(path.resolve(a)).root.toLowerCase() === path.parse(path.resolve(b)).root.toLowerCase()

function formatSize(bytes) {
  const gb = bytes / 1024 ** 3
  return gb >= 1 ? `${gb.toFixed(1)} ГБ` : `${Math.max(1, Math.round(bytes / 1024 ** 2))} МБ`
}

// Запуск процесса с обработкой ошибок (без краха main-процесса)
function launchProcess(bin, args, opts) {
  return new Promise((resolve) => {
    let child
    try {
      child = spawn(bin, args, opts)
    } catch (e) {
      resolve({ error: e.message })
      return
    }
    child.on('error', (e) => resolve({ error: e.message }))
    child.on('spawn', () => resolve({ ok: true, pid: child.pid ?? null }))
    if (opts?.detached) child.unref()
  })
}

// Понятная причина, почему Windows не запустила файл (коды ошибок Win32)
function explainLaunchError(code, message) {
  switch (code) {
    case 1223: return 'запуск отменён в окне «Разрешить этому приложению вносить изменения?». Запустите установку ещё раз и нажмите «Да»'
    case 225: return 'Защитник Windows заблокировал файл как опасный. Посмотрите «Безопасность Windows → Журнал защиты» и проверку на вирусы в карточке игры'
    case 1260: case 4551: case 4556:
      return 'файл заблокирован политикой Windows (Интеллектуальное управление приложениями или ограничения администратора)'
    case 2: case 3: return 'файл установщика не найден — возможно, его удалил антивирус. Проверьте файлы раздачи и скачайте заново'
    case 5: return 'нет доступа к файлу установщика. Возможно, его держит антивирус — подождите минуту и попробуйте снова'
    case 32: return 'файл установщика занят другой программой (антивирус ещё проверяет его). Подождите минуту и попробуйте снова'
    case 193: case 216: return 'файл повреждён или не является программой Windows. Проверьте файлы раздачи и скачайте заново'
    default: return message ? `${message}${code ? ` (код ${code})` : ''}` : 'Windows не смогла запустить файл'
  }
}

// ShellExecute с аргументами (обходит блокировку свежих exe в CreateProcess)
function launchViaShell(exePath, args, cwd) {
  return new Promise((resolve) => {
    const fp = String(exePath).replace(/'/g, "''")
    const wd = String(cwd || path.dirname(exePath)).replace(/'/g, "''")
    const argLine = (args || []).map(String).join(' ').replace(/'/g, "''")
    // Process.Start с ShellExecute (как двойной клик) вместо Start-Process: тот прячет код ошибки
    // Windows в тексте и дописывает пробел в конец командной строки (у NSIS путь — последним).
    // При сбое отдаём код и текст — по ним объясняем причину игроку.
    const ps = [
      '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
      'try {',
      '$i = New-Object System.Diagnostics.ProcessStartInfo',
      `$i.FileName = '${fp}'; $i.Arguments = '${argLine}'; $i.WorkingDirectory = '${wd}'; $i.UseShellExecute = $true`,
      '$p = [System.Diagnostics.Process]::Start($i); if ($p) { Write-Output $p.Id } else { Write-Output 0 } }',
      "catch { $e = $_.Exception; while ($e.InnerException) { $e = $e.InnerException }; Write-Output ('FAIL:' + $e.NativeErrorCode + ':' + $e.Message); exit 1 }",
    ].join('\n')
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', ps], {
      windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
    })
    let out = ''
    child.stdout.on('data', (d) => { out += d.toString() })
    child.on('error', (e) => resolve({ error: e.message }))
    child.on('exit', (code) => {
      if (code === 0) {
        const pid = parseInt(out.trim().split(/\r?\n/).pop(), 10)
        resolve({ ok: true, pid: Number.isFinite(pid) && pid > 0 ? pid : null })
      } else {
        const fail = /FAIL:(\d*):(.*)/.exec(out)
        const winCode = fail?.[1] ? Number(fail[1]) : null
        resolve({ error: explainLaunchError(winCode, (fail?.[2] || '').trim()), winCode, cancelled: winCode === 1223 })
      }
    })
  })
}

// Разделение пути и аргументов запуска (порт resolve-launch-command из Hydra):
// "game.exe" + '-windowed -nolauncher' -> { command: 'game.exe', args: ['-windowed','-nolauncher'] }
function parseLaunchArgs(exePath, launchOptions) {
  const options = String(launchOptions || '').trim()
  if (!options) return { command: exePath, args: [] }
  const args = []
  const re = /"([^"]*)"|(\S+)/g
  let m
  while ((m = re.exec(options))) args.push(m[1] ?? m[2])
  return { command: exePath, args }
}

// Запуск игры: shell.openPath (ShellExecute, как в Hydra launch-game.ts),
// при аргументах — spawn, при EACCES — Start-Process
async function launchGameExe(exePath, launchOptions) {
  if (!exePath || !fs.existsSync(exePath)) return { error: 'Файл не найден: ' + exePath }
  const cwd = path.dirname(exePath)
  const { command, args } = parseLaunchArgs(exePath, launchOptions)

  // .bat/.cmd — только через shell
  if (/\.(bat|cmd)$/i.test(command)) {
    const err = await shell.openPath(command)
    if (err) return { error: err }
    return { ok: true, pid: null }
  }

  // Без аргументов — shell.openPath (PID недоступен, время игры считает process-watcher)
  if (args.length === 0) {
    const err = await shell.openPath(command)
    if (!err) return { ok: true, pid: null }
  }

  let res = await launchProcess(command, args, { cwd, detached: true, stdio: 'ignore' })
  if (res.ok) return res

  res = await launchViaShell(command, args, cwd)
  if (res.ok) return res

  // повтор через 1.5 сек — файл мог быть занят антивирусом после загрузки
  await new Promise(r => setTimeout(r, 1500))
  return await launchProcess(command, args, { cwd, detached: true, stdio: 'ignore' })
}

// Снимает метку блокировки (Zone.Identifier / Mark of the Web) со всех файлов папки
function unblockFolder(target) {
  return new Promise((resolve) => {
    let isFile = false
    try { isFile = fs.statSync(target).isFile() } catch {}
    const fp = String(target).replace(/'/g, "''")
    const ps = isFile
      ? `Unblock-File -LiteralPath '${fp}' -ErrorAction SilentlyContinue`
      : `Get-ChildItem -LiteralPath '${fp}' -Recurse -File -ErrorAction SilentlyContinue | Unblock-File -ErrorAction SilentlyContinue`
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', ps], {
      windowsHide: true, stdio: 'ignore',
    })
    const timer = setTimeout(() => resolve(), 15000)
    child.on('error', () => { clearTimeout(timer); resolve() })
    child.on('exit', () => { clearTimeout(timer); resolve() })
  })
}

// Можно ли запускать файл как игру: не установщик и не утилита (QuickSFV, unins, redist…).
// Скрипты-запускалки (.bat) проверяет isLaunchTarget.
function isGameExe(file) {
  const base = path.basename(String(file || ''))
  return /\.exe$/i.test(base) && !INSTALLER_NAME_RE.test(base) && !EXE_EXCLUDE_RE.test(base)
}

// Имя игры для показа (оверлей, «Играет в …» у друзей): название из каталога, а без него —
// имя папки без мусора раздачи: «stardew_valley_78674» → «Stardew Valley»,
// «Little Nightmares III [FitGirl Repack]» → «Little Nightmares III», «RimWorld v1 6 4633 by Pioneer» → «RimWorld»
function gameDisplayName(entry) {
  const title = String(entry?.title || '').trim()
  if (title) return title
  const raw = String(entry?.name || '')
  let s = raw
    .replace(/\[[^\]]*\]|\([^)]*\)|\{[^}]*\}/g, ' ')
    .replace(/-(rune|codex|flt|tenoke|plaza|skidrow|razor1911|dodi|elamigos|empress|gog)$/i, '')
    .replace(/[_.]+/g, ' ')
    // «Enter-the-Gungeon-v2…»: имя без пробелов, слова через дефис
    .replace(/^[^\s]*-[^\s]*-[^\s]*.*$/, (m) => (m.includes(' ') && m.indexOf(' ') > m.lastIndexOf('-') ? m : m.replace(/-/g, ' ')))
    .replace(/\s+(v|ver|version)\s*\d[\w .-]*$/i, '')
    .replace(/\s+(by|от)\s+\S+.*$/i, '')
    .replace(/\s+(repack|portable|multi\d*|gog|rune|codex|flt|tenoke|elamigos|fitgirl|dodi)\b.*$/i, '')
    .replace(/(\s+\d{4,})+\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!s) return raw
  // всё строчными (имя файла) — первые буквы слов заглавными
  if (s === s.toLowerCase()) s = s.replace(/(^|\s)(\p{L})/gu, (m, sp, ch) => sp + ch.toUpperCase())
  return s
}

async function launchInstalledGame(entry, launchOptions) {
  if (!entry?.exePath || !fs.existsSync(entry.exePath)) {
    return { error: 'Исполняемый файл игры не найден' }
  }
  return launchGameExe(entry.exePath, launchOptions)
}

// Запуск установщика игры вручную пользователем.
// ShellExecute ПЕРВЫМ (как двойной клик): корректно поднимает UAC и показывает окно.
// spawn(CreateProcess) у requireAdministrator-репаков создаёт невидимую заглушку без окна
// args — ключи установщика (например, /DIR="…" — папка по умолчанию в мастере Inno Setup)
async function launchInstaller(installerPath, args = []) {
  if (!installerPath || !fs.existsSync(installerPath)) return { error: 'Файл не найден: ' + installerPath }
  const cwd = path.dirname(installerPath)
  const first = await launchViaShell(installerPath, args, cwd)
  // отказ в окне UAC или блокировка Защитником/политикой — повтор ничего не даст
  if (first.ok || first.cancelled || [225, 1260, 4551, 4556].includes(first.winCode)) return first
  const res = await launchProcess(installerPath, args, { cwd, detached: true, stdio: 'ignore', windowsVerbatimArguments: true })
  if (res.ok) return res
  await new Promise(r => setTimeout(r, 1500))
  const last = await launchViaShell(installerPath, args, cwd)
  return last.ok ? last : (last.winCode ? last : first)
}

// Ждёт завершения процесса по PID; EPERM = процесс жив (запущен с повышением)
function waitProcessExit(pid, timeoutMs = 2 * 60 * 60 * 1000) {
  return new Promise((resolve) => {
    if (!pid) { resolve(false); return }
    const startedAt = Date.now()
    const poll = () => {
      try {
        process.kill(pid, 0)
      } catch (e) {
        if (e.code === 'ESRCH') { resolve(true); return }
      }
      if (Date.now() - startedAt > timeoutMs) { resolve(false); return }
      setTimeout(poll, 2000)
    }
    poll()
  })
}

function sanitizeName(name) {
  let clean = String(name || 'Game')
    // убираем расширение архива из имени торрента ("Happy.Endings.rar" -> "Happy.Endings")
    .replace(/\.(part\d+\.rar|r\d{2}|\d{3}|rar|zip|7z)$/i, '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
    .replace(/\./g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return (clean || 'Game').slice(0, 100)
}

function uniqueDest(dir) {
  if (!fs.existsSync(dir)) return dir
  let i = 2
  while (fs.existsSync(`${dir} (${i})`)) i++
  return `${dir} (${i})`
}

// Асинхронно: rename не прошёл (папка заблокирована qBittorrent) — копируем на threadpool,
// чтобы не блокировать главный поток; исходник доудалится qb при удалении торрента
async function moveFolder(src, destBase, name) {
  await fs.promises.mkdir(destBase, { recursive: true })
  const dest = uniqueDest(path.join(destBase, name))
  try {
    await fs.promises.rename(src, dest)
    return dest
  } catch {}
  await fs.promises.cp(src, dest, { recursive: true })
  await fs.promises.rm(src, { recursive: true, force: true }).catch(() => {})
  return dest
}

// --- Пути скачивания и установки (машинные настройки пользователя) ---
// Лежат рядом с реестром игр (userData/app-paths.json): пути привязаны к
// компьютеру, поэтому не уезжают в общий JSON настроек аккаунта.
// Пользователь выбирает только диск, папки на нём лаунчер задаёт сам: X:\Lustre\Downloads
// и X:\Lustre\Games. На системном диске — папки в данных лаунчера, как и раньше.
const APP_PATHS_DEFAULTS = {
  downloadDrive: '',     // '' — системный диск
  installDrive: '',      // '' — системный диск
  askDownloadDir: true,  // спрашивать диск при каждом скачивании
  askInstallDir: true,   // спрашивать диск при каждой установке
  launchAtLogin: false,  // запускать лаунчер вместе с Windows (HKCU Run)
  autoInstallSetups: true, // ставить игры из setup.exe без мастера, в папку установки лаунчера
  storageSetupDone: false, // при первом запуске игрок выбрал диск для игр (окно «Где хранить игры»)
  qbWebPort: 9091,       // порт веб-интерфейса qBittorrent (к нему подключается лаунчер)
  qbWebUser: 'admin',    // логин Web UI (дефолт qBittorrent)
  qbWebPass: '',         // пароль Web UI; шифруется safeStorage при сохранении
}

function appPathsFile() {
  return path.join(app.getPath('userData'), 'app-paths.json')
}

function loadAppPaths() {
  try {
    return { ...APP_PATHS_DEFAULTS, ...JSON.parse(fs.readFileSync(appPathsFile(), 'utf8')) }
  } catch {
    return { ...APP_PATHS_DEFAULTS }
  }
}

function saveAppPaths(patch) {
  const next = { ...loadAppPaths(), ...patch }
  try { fs.writeFileSync(appPathsFile(), JSON.stringify(next, null, 2), 'utf8') } catch {}
  return next
}

const DRIVE_FOLDERS = { downloadDrive: 'Downloads', installDrive: 'Games' }

const systemDrive = () => path.parse(app.getPath('userData')).root.toUpperCase()

// «d», «D:», «D:\Games» → «D:\»; всё остальное (в том числе сетевые пути) → ''
function normalizeDrive(value) {
  const m = /^([a-z]):/i.exec(String(value || '').trim())
  return m ? `${m[1].toUpperCase()}:\\` : ''
}

// Буквы приводов CD/DVD, в том числе подключённых образов .iso (DriveType 5): они только для
// чтения, и выбор такого «диска» для игр давал ошибку «Нет доступа к диску». Список обновляется
// в фоне — listDrives синхронный и вызывается часто.
let opticalDrives = new Set()
let opticalCheckedAt = 0
function refreshOpticalDrives() {
  if (Date.now() - opticalCheckedAt < 30000) return
  opticalCheckedAt = Date.now()
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    "Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=5' | ForEach-Object { $_.DeviceID }"],
  { windowsHide: true, timeout: 15000 }, (err, stdout) => {
    if (err) return
    opticalDrives = new Set(String(stdout).split(/\r?\n/).map((s) => s.trim().toUpperCase()).filter((s) => /^[A-Z]:$/.test(s)))
  })
}
refreshOpticalDrives()

function listDrives() {
  refreshOpticalDrives()
  const drives = []
  for (const letter of 'CDEFGHIJKLMNOPQRSTUVWXYZ') {
    const root = `${letter}:\\`
    try {
      if (opticalDrives.has(`${letter}:`)) continue
      if (!fs.existsSync(root)) continue
      const st = fs.statfsSync(root)
      if (!st.blocks) continue
      drives.push({ root, total: st.blocks * st.bsize, free: st.bavail * st.bsize })
    } catch { /* диск недоступен */ }
  }
  return drives
}

// Папка лаунчера на выбранном диске; '' — диск системный, используется папка по умолчанию
function folderOnDrive(key) {
  const drive = normalizeDrive(loadAppPaths()[key])
  if (!drive || drive === systemDrive()) return ''
  return path.join(drive, 'Lustre', DRIVE_FOLDERS[key])
}

// Раньше можно было указать любую папку. Переводим на выбор диска: диск берём из старого пути,
// а сам путь запоминаем, чтобы лаунчер узнавал скачанное и установленное туда раньше.
function migrateCustomPaths() {
  let raw = {}
  try { raw = JSON.parse(fs.readFileSync(appPathsFile(), 'utf8')) } catch { return }
  const patch = {}
  for (const [oldKey, driveKey, listKey] of [['downloadDir', 'downloadDrive', 'legacyDownloadDirs'], ['installDir', 'installDrive', 'legacyInstallDirs']]) {
    const old = String(raw[oldKey] || '').trim()
    if (!old) continue
    const drive = normalizeDrive(old)
    patch[driveKey] = drive && drive !== systemDrive() ? drive : ''
    patch[listKey] = [...new Set([...(raw[listKey] || []), old])]
    patch[oldKey] = ''
  }
  if (Object.keys(patch).length) saveAppPaths(patch)
}

const legacyDirs = (key) => (loadAppPaths()[key] || []).filter((d) => typeof d === 'string' && d)

// Старая папка игр по умолчанию — внутри профиля Windows (AppData\Roaming\LustreHub\games)
const oldDefaultGamesDir = () => path.join(app.getPath('userData'), 'games')

// Папка игр. По умолчанию — Lustre\Games в корне системного диска (C:\Lustre\Games), а не в
// AppData: путь к профилю содержит имя пользователя, и с кириллицей в нём (C:\Users\Суета)
// старые Unity-игры падают через несколько секунд после запуска (Cuphead, 0xe06d7363).
// Если создать папку в корне диска нельзя (нет прав) — прежняя папка в AppData.
function getGamesDir() {
  const chosen = folderOnDrive('installDrive')
  for (const dir of [chosen || path.join(systemDrive(), 'Lustre', DRIVE_FOLDERS.installDrive), oldDefaultGamesDir()]) {
    try {
      fs.mkdirSync(dir, { recursive: true })
      return dir
    } catch { /* нет прав — следующий вариант */ }
  }
  return oldDefaultGamesDir()
}

// Игры, поставленные в прежнюю папку по умолчанию (AppData), остаются на месте: папка
// запоминается среди прежних папок установки — лаунчер находит такие игры и удаляет их целиком.
function rememberOldGamesDir() {
  const old = oldDefaultGamesDir()
  if (!fs.existsSync(old) || path.resolve(getGamesDir()).toLowerCase() === path.resolve(old).toLowerCase()) return
  const list = legacyDirs('legacyInstallDirs')
  if (!list.some((d) => path.resolve(d).toLowerCase() === path.resolve(old).toLowerCase())) {
    saveAppPaths({ legacyInstallDirs: [...list, old] })
  }
}

function registryPath() {
  return path.join(app.getPath('userData'), 'installed-games.json')
}

function loadRegistry() {
  try { return JSON.parse(fs.readFileSync(registryPath(), 'utf8')) } catch { return [] }
}

function saveRegistry(list) {
  fs.writeFileSync(registryPath(), JSON.stringify(list, null, 2), 'utf8')
}

function registerGame(entry) {
  const list = loadRegistry().filter(g => g.id !== entry.id)
  list.push(entry)
  saveRegistry(list)
  return entry
}

function removeGameEntry(id) {
  saveRegistry(loadRegistry().filter(g => g.id !== id))
}

// Ярлык игры на рабочем столе
function createDesktopShortcut(name, targetPath) {
  return new Promise((resolve) => {
    let desktop
    try { desktop = app.getPath('desktop') } catch { desktop = path.join(os.homedir(), 'Desktop') }
    const lnk = path.join(desktop, `${sanitizeName(name)}.lnk`)
    const lp = String(lnk).replace(/'/g, "''")
    const tp = String(targetPath).replace(/'/g, "''")
    const wd = String(path.dirname(targetPath)).replace(/'/g, "''")
    const ps = [
      '$ws = New-Object -ComObject WScript.Shell',
      `$s = $ws.CreateShortcut('${lp}')`,
      `$s.TargetPath = '${tp}'`,
      `$s.WorkingDirectory = '${wd}'`,
      '$s.Save()',
    ].join('\n')
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', ps], {
      windowsHide: true, stdio: 'ignore',
    })
    child.on('error', (e) => resolve({ error: e.message }))
    child.on('exit', (code) => resolve(code === 0 ? { ok: true, path: lnk } : { error: 'Код выхода ' + code }))
  })
}

module.exports = {
  gameDisplayName,
  isGameExe,
  isLaunchScript,
  isLaunchTarget,
  extractorsFor,
  getBundled7z,
  detectInstall,
  extractArchive,
  ISO_FILE_RE,
  mountIso,
  dismountIso,
  hoistGameRoot,
  findInstallerIn,
  largestArchive,
  extractNestedArchives,
  detectInstallerType,
  silentInstallCommand,
  wizardDirArgs,
  gameNameVariants,
  defaultWizardDirs,
  runInstallerSilently,
  installerNeedsAdmin,
  isInstallerStub,
  isProtectedPath,
  isInside,
  samePath,
  freeSpace,
  pathSize,
  sameVolume,
  formatSize,
  archiveGroupOf,
  rankGameExecutable,
  findGameRootFromExe,
  parseLaunchArgs,
  sanitizeName,
  uniqueDest,
  moveFolder,
  getGamesDir,
  systemDrive,
  normalizeDrive,
  listDrives,
  folderOnDrive,
  rememberOldGamesDir,
  migrateCustomPaths,
  legacyDirs,
  loadAppPaths,
  saveAppPaths,
  loadRegistry,
  // нужен process-watcher.cjs (накопление playtimeMs): без экспорта каждое накопление падало
  // с «saveRegistry is not a function», и ошибку глотал catch — время в реестре стояло на нуле
  saveRegistry,
  registerGame,
  removeGameEntry,
  launchInstalledGame,
  launchInstaller,
  waitProcessExit,
  unblockFolder,
  createDesktopShortcut,
}
