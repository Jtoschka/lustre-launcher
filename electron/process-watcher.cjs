// Учёт времени игры (порт process-watcher из Hydra, упрощённый для Windows):
// после запуска игры поллинг процессов; пока процесс жив — playtimeMs растёт в реестре
const { spawn, execFile } = require('node:child_process')
const path = require('node:path')
const { loadRegistry, saveRegistry, isGameExe, isLaunchScript } = require('./installer.cjs')

const TICK_MS = 15000
// Больше этого за одну проверку не засчитываем: пропуск проверок (сон ПК, зависание) — не игра
const MAX_TICK_DELTA_MS = 60000
const tracked = new Map()
let timer = null
let ticking = false
let suspended = false
const listeners = new Set()

// Имена exe, которые носят разные игры (RPG Maker / NW.js, лаунчеры-обёртки): по одному имени
// их не отличить — такую игру проверяем только по пути
const GENERIC_EXE = new Set([
  'game.exe', 'launcher.exe', 'start.exe', 'play.exe', 'nw.exe', 'run.exe', 'setup.exe', 'app.exe',
  'main.exe', 'client.exe', 'pythonw.exe', 'python.exe', 'javaw.exe', 'java.exe', 'cmd.exe', 'conhost.exe',
  'unitycrashhandler64.exe', 'unitycrashhandler32.exe', 'crashreporter.exe',
])
const isGenericExe = (base) => !base || GENERIC_EXE.has(String(base).toLowerCase())

// Папка игры как префикс пути: «d:\games\far cry 3» не должна совпадать с «d:\games\far cry 3 blood dragon»
const dirPrefix = (dir) => (dir ? dir.replace(/[\\/]+$/, '') + path.sep : '')

// Начать следить за игрой (вызывается после успешного запуска); onExit — вызовется, когда процесс исчезнет
function track(entry, onExit) {
  if (!entry?.id || !entry?.exePath) return
  // Игра запускается скриптом (Start.bat): сам скрипт — это cmd.exe, который тут же закрывается.
  // Следим за процессами из папки игры, а когда найдём exe игры, дальше проверяем его по имени.
  const script = isLaunchScript(entry.exePath)
  const installPath = entry.installPath || (script ? path.dirname(entry.exePath) : '')
  tracked.set(entry.id, {
    id: entry.id,
    catalogId: Number(entry.catalogId) || 0,
    name: entry.name || '',
    exePath: String(entry.exePath).toLowerCase(),
    exeBase: script ? '' : path.basename(entry.exePath).toLowerCase(),
    installPath: dirPrefix(installPath ? String(installPath).toLowerCase() : ''),
    script,
    last: Date.now(),
    onExit: typeof onExit === 'function' ? onExit : null,
  })
  if (!timer) timer = setInterval(tick, TICK_MS)
}

// Подписка на начисленное время: fn({ id, catalogId, name, deltaMs }) — main.js пересылает его в окно,
// а оттуда оно уходит на сервер. Возвращает отписку.
function onPlaytime(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

// Сон ПК: пока спит — счёт стоит, после пробуждения отсчёт идёт с момента пробуждения
function suspend() { suspended = true }
function resume() {
  suspended = false
  const now = Date.now()
  for (const g of tracked.values()) g.last = now
}

// Игры, за которыми сейчас идёт учёт (для окна, перезагруженного во время игры)
function runningGames() {
  return [...tracked.values()].map((g) => ({ id: g.id, catalogId: g.catalogId || 0, name: g.name || '' }))
}

// Список процессов: "имя|путь" (путь может быть пуст — процесс повышен)
function listProcesses() {
  return new Promise((resolve) => {
    const ps = [
      '$OutputEncoding = [Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
      'Get-Process | ForEach-Object { $p = $null; try { $p = $_.Path } catch {}; "$($_.ProcessName)|$p" }',
    ].join('\n')
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], {
      windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
    })
    let out = ''
    child.stdout.on('data', (d) => { out += d.toString() })
    child.on('error', () => resolve([]))
    child.on('exit', () => {
      resolve(out.split(/\r?\n/).filter(Boolean).map((l) => {
        const i = l.indexOf('|')
        return { name: l.slice(0, i), path: l.slice(i + 1) }
      }))
    })
  })
}

// Только имена запущенных exe — через tasklist: в десятки раз дешевле, чем запуск PowerShell
// (тот при каждом вызове поднимал процесс на ~100 МБ и около секунды процессорного времени).
// Имена в нижнем регистре, с «.exe». null — tasklist недоступен.
function listProcessNames() {
  return new Promise((resolve) => {
    execFile('tasklist', ['/fo', 'csv', '/nh'], { windowsHide: true, timeout: 10000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => {
      if (err) { resolve(null); return }
      const names = new Set()
      for (const line of String(stdout).split(String.fromCharCode(10))) {
        const m = /^"([^"]+)"/.exec(line)
        if (m) names.add(m[1].toLowerCase())
      }
      resolve(names)
    })
  })
}

function isGameRunning(proc, g) {
  const pPath = (proc.path || '').toLowerCase()
  if (pPath) {
    // процессы из папки игры (лаунчеры-обёртки) тоже считаем
    if (g.installPath && pPath.startsWith(g.installPath)) return true
    return pPath === g.exePath
  }
  // путь недоступен (повышенный процесс) — сверяем имя (ProcessName приходит без «.exe»),
  // но не общее вроде Game.exe: иначе чужая игра с тем же именем продлевала сессию
  return !isGenericExe(g.exeBase) && `${(proc.name || '').toLowerCase()}.exe` === g.exeBase
}

const norm = (p) => String(p || '').toLowerCase().replace(/[\\/]+$/, '')

/**
 * Процесс — установленная игра, запущенная в обход лаунчера (ярлык, exe из папки)?
 * Строже, чем при уже идущем учёте: exe игры или другой exe из её папки, но не утилита
 * (деинсталлятор, обработчик сбоев, redist — isGameExe отсекает их).
 */
function isGameProcess(proc, entry) {
  const exePath = norm(entry.exePath)
  const installPath = norm(entry.installPath)
  const exeBase = path.basename(exePath)
  const pPath = norm(proc.path)
  if (pPath) {
    if (pPath === exePath) return true
    return !!installPath && pPath.startsWith(installPath + path.sep) && isGameExe(pPath)
  }
  return !isGenericExe(exeBase) && `${(proc.name || '').toLowerCase()}.exe` === exeBase
}

const isTracked = (id) => tracked.has(id)

function accumulate(g, now) {
  // у каждой игры свой отсчёт: игра, начатая между проверками, не получает чужие секунды
  const deltaMs = Math.max(0, Math.min(now - g.last, MAX_TICK_DELTA_MS))
  g.last = now
  if (!deltaMs) return
  try {
    const list = loadRegistry()
    const entry = list.find((x) => x.id === g.id)
    if (entry) {
      entry.playtimeMs = (entry.playtimeMs || 0) + deltaMs
      entry.lastPlayedAt = now
      saveRegistry(list)
      if (entry.catalogId) g.catalogId = Number(entry.catalogId) || g.catalogId
    }
  } catch (err) {
    // не молчим: так полгода прятался неэкспортированный saveRegistry
    console.warn('[Playtime] не удалось сохранить время игры:', err?.message || err)
  }
  for (const fn of listeners) {
    try { fn({ id: g.id, catalogId: g.catalogId || 0, name: g.name, deltaMs }) } catch { /* окно закрыто */ }
  }
}

// Имя exe можно проверить дешёвым tasklist, только если оно своё у игры: не общее (Game.exe)
// и нет другой установленной игры с тем же exe
function nameIsUnique(g) {
  if (isGenericExe(g.exeBase)) return false
  try {
    return loadRegistry().filter((x) => x.exePath && path.basename(String(x.exePath)).toLowerCase() === g.exeBase).length <= 1
  } catch { return false }
}

async function tick() {
  if (tracked.size === 0) {
    clearInterval(timer)
    timer = null
    return
  }
  // проверка может идти дольше интервала (PowerShell) — параллельная вторая дала бы двойной onExit
  if (ticking) return
  ticking = true
  try {
    await checkTracked()
  } finally {
    ticking = false
  }
}

async function checkTracked() {
  const now = Date.now()
  if (suspended) {
    for (const g of tracked.values()) g.last = now
    return
  }
  // Быстрая проверка по имени exe; список процессов с путями (PowerShell) — только если exe игры
  // не видно (игра закрылась или её держит лаунчер-обёртка из той же папки) или имя не уникально
  const names = await listProcessNames()
  let procs = null
  for (const [id, g] of [...tracked]) {
    if (g.exeBase && names?.has(g.exeBase) && nameIsUnique(g)) { accumulate(g, now); continue }
    procs ??= await listProcesses()
    const running = procs.filter((p) => isGameRunning(p, g))
    if (running.length) {
      accumulate(g, now)
      // запущено скриптом: запоминаем exe игры из её папки — дальше хватит дешёвой проверки по имени
      if (g.script && !g.exeBase) {
        const exe = running.find((p) => p.path && isGameExe(p.path))
        if (exe) g.exeBase = path.basename(exe.path).toLowerCase()
      }
    } else {
      tracked.delete(id)
      if (g.onExit) { try { g.onExit(id) } catch {} }
    }
  }
}

module.exports = { track, isTracked, listProcesses, listProcessNames, isGameProcess, onPlaytime, suspend, resume, runningGames, isGenericExe }
