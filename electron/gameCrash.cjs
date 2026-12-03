// gameCrash.cjs — отчёт Windows о сбое игры. Когда игра падает, Windows пишет в журнал «Приложение»
// событие 1000 (Application Error): сбойный exe и его версия, сбойный модуль, код исключения.
// Раньше поддержка просила игрока искать его в eventvwr.msc — теперь лаунчер находит его сам.
const { execFile } = require('node:child_process')
const path = require('node:path')

const SINCE_MARGIN_MS = 5000

// Свойства события 1000 (Application Error) не зависят от языка Windows:
// 0 имя exe, 1 версия exe, 3 сбойный модуль, 4 его версия, 6 код исключения, 7 смещение,
// 10 путь к exe, 11 путь к модулю
function psScript(sinceMs) {
  return [
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    `$since = [DateTimeOffset]::FromUnixTimeMilliseconds(${Math.max(0, Math.floor(sinceMs))}).LocalDateTime`,
    "$ev = Get-WinEvent -FilterHashtable @{ LogName = 'Application'; ProviderName = 'Application Error'; Id = 1000; StartTime = $since } -MaxEvents 30 -ErrorAction SilentlyContinue",
    '$ev | ForEach-Object { $p = $_.Properties; [pscustomobject]@{',
    '  app = [string]$p[0].Value; appVersion = [string]$p[1].Value; module = [string]$p[3].Value; moduleVersion = [string]$p[4].Value;',
    '  code = [string]$p[6].Value; offset = [string]$p[7].Value; appPath = [string]$p[10].Value; modulePath = [string]$p[11].Value;',
    "  at = $_.TimeCreated.ToUniversalTime().ToString('o') } } | ConvertTo-Json -Compress",
  ].join('\n')
}

function runPs(script, timeoutMs = 8000) {
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, timeout: timeoutMs, maxBuffer: 2 * 1024 * 1024 },
      (err, stdout) => resolve(err ? '' : String(stdout || '').trim()))
  })
}

const norm = (p) => path.resolve(String(p || '')).toLowerCase()
const hex = (v) => {
  const s = String(v || '').trim().toLowerCase().replace(/^0x/, '')
  return /^[0-9a-f]+$/.test(s) ? `0x${s.padStart(8, '0')}` : String(v || '')
}

/** Коды исключений, которые чаще всего видит поддержка: что они значат для игрока */
const EXCEPTION_HINTS = {
  '0xc0000005': 'ошибка доступа к памяти: часто из-за повреждённых или несовместимых файлов игры, модов, разгона или нехватки памяти',
  '0xc0000409': 'игра аварийно остановила себя (повреждение данных в памяти): часто повреждённые файлы или моды',
  '0xc0000374': 'повреждение памяти (heap): часто моды, сторонние DLL или повреждённые файлы',
  '0xc000001d': 'процессор не поддерживает нужную игре инструкцию (например, AVX)',
  '0xc0000135': 'не найдена нужная DLL: не установлены Visual C++ Redistributable, DirectX или .NET',
  '0xc000007b': 'смешаны 32- и 64-битные файлы (часто DLL в папке игры или системные библиотеки)',
  '0xe0434352': 'необработанная ошибка .NET-приложения',
  '0x80000003': 'игра остановилась на точке отладки (обычно внутренняя ошибка самой игры)',
  '0xc00000fd': 'переполнение стека',
}

/**
 * Последний отчёт о сбое для игры из папки installPath (или exe exePath) начиная с sinceMs.
 * null — сбоя в журнале нет (игра закрылась сама) или журнал недоступен.
 */
async function findCrashEvent({ installPath, exePath, sinceMs }) {
  if (process.platform !== 'win32' || (!installPath && !exePath)) return null
  const out = await runPs(psScript((sinceMs || Date.now()) - SINCE_MARGIN_MS))
  if (!out) return null
  let list
  try { list = JSON.parse(out) } catch { return null }
  list = Array.isArray(list) ? list : [list]
  const dir = installPath ? norm(installPath) + path.sep : ''
  const exe = exePath ? norm(exePath) : ''
  const own = list.filter((e) => {
    const p = norm(e?.appPath)
    return (exe && p === exe) || (dir && p.startsWith(dir))
  })
  if (!own.length) return null
  const e = own.sort((a, b) => String(b.at).localeCompare(String(a.at)))[0]
  const code = hex(e.code)
  return {
    app: e.app || path.basename(e.appPath || ''),
    appVersion: e.appVersion || '',
    module: e.module || '',
    moduleVersion: e.moduleVersion || '',
    code,
    hint: EXCEPTION_HINTS[code] || '',
    offset: hex(e.offset),
    appPath: e.appPath || '',
    modulePath: e.modulePath || '',
    at: e.at || '',
  }
}

module.exports = { findCrashEvent, EXCEPTION_HINTS }
