// Проверка скачанной игры Защитником Windows перед установкой.
//
// Используется консольный сканер MpCmdRun.exe, который есть в каждой Windows 10/11.
// -DisableRemediation: найденное не удаляется и не помещается в карантин — решает игрок.
// Если Защитник отключён или заменён другим антивирусом, проверка пропускается (unavailable).

const { spawn, execFile } = require('node:child_process')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const SCAN_TIMEOUT_MS = 40 * 60 * 1000

/** Путь к MpCmdRun.exe: свежая платформа из ProgramData, иначе стандартная папка */
function findMpCmdRun() {
  const platform = path.join(process.env.ProgramData || 'C:\\ProgramData', 'Microsoft', 'Windows Defender', 'Platform')
  try {
    // папки с номером версии (4.18.…); «CurrentVersion» — ссылка на одну из них, её берём последней
    const versions = fs.readdirSync(platform)
      .filter((v) => fs.existsSync(path.join(platform, v, 'MpCmdRun.exe')))
      .sort((a, b) => Number(/^\d/.test(b)) - Number(/^\d/.test(a)) || b.localeCompare(a, undefined, { numeric: true }))
    if (versions.length) {
      const version = /^\d/.test(versions[0]) ? versions[0] : ''
      return { exe: path.join(platform, versions[0], 'MpCmdRun.exe'), version }
    }
  } catch { /* папки нет */ }
  const legacy = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Windows Defender', 'MpCmdRun.exe')
  return fs.existsSync(legacy) ? { exe: legacy, version: '' } : null
}

/** Названия угроз из вывода MpCmdRun («Threat : Trojan:Win32/…») */
function parseThreats(output) {
  const found = new Set()
  for (const m of String(output).matchAll(/^\s*Threat\s*:\s*(.+?)\s*$/gim)) found.add(m[1])
  // «Unknown» Защитник пишет рядом с настоящим названием — лишняя строка, не отдельная угроза
  const named = [...found].filter((t) => !/^unknown$/i.test(t))
  return named.length ? named : [...found]
}

const MAX_REPORTED_FILES = 20
const MAX_HASH_BYTES = 2 * 1024 ** 3 // больше — не хешируем (огромный архив целиком читать долго)

/**
 * Файлы, на которые сработал Защитник, из блока «LIST OF DETECTED THREATS»:
 *   Threat    : HackTool:Win32/Crack!MTB
 *   Resources : 1 total
 *       file  : D:\Downloads\Game\steam_api64.dll
 * Файл внутри архива Защитник пишет как «D:\…\game.zip->bin/crack.dll».
 * Итог: [{ threat, file }] — file как в выводе (полный путь).
 */
function parseDetections(output) {
  const out = []
  let threat = ''
  for (const line of String(output).split(/\r?\n/)) {
    const t = /^\s*Threat\s*:\s*(.+?)\s*$/i.exec(line)
    if (t) { threat = /^unknown$/i.test(t[1]) && threat ? threat : t[1]; continue }
    const f = /^\s*(?:file|containerfile)\s*:\s*(.+?)\s*$/i.exec(line)
    if (f && threat && !out.some((d) => d.file === f[1] && d.threat === threat)) out.push({ threat, file: f[1] })
  }
  return out
}

/**
 * Что отправить в каталог о найденных файлах: путь относительно проверенной папки (без имени
 * пользователя и диска) и SHA-256 самого файла — по нему в админке видно, кряк это или чужой exe.
 * Для файла в архиве хешируется архив, путь внутри архива сохраняется после «->».
 */
async function describeDetections(detections, root) {
  const rootAbs = path.resolve(root)
  const rootIsFile = (() => { try { return fs.statSync(rootAbs).isFile() } catch { return false } })()
  const base = rootIsFile ? path.dirname(rootAbs) : rootAbs
  const files = []
  for (const d of detections.slice(0, MAX_REPORTED_FILES)) {
    const [outer, ...inner] = d.file.split('->')
    const abs = path.resolve(outer)
    const rel = path.relative(base, abs)
    const shown = !rel || rel.startsWith('..') || path.isAbsolute(rel) ? path.basename(abs) : rel
    let sha256 = ''
    try { if (fs.statSync(abs).size <= MAX_HASH_BYTES) sha256 = await sha256File(abs) } catch { /* файл уже удалён */ }
    files.push({ threat: d.threat, path: [shown.replace(/\\/g, '/'), ...inner].join('->').slice(0, 260), sha256 })
  }
  return files
}

/**
 * Проверить файл или папку.
 * Итог: { status: 'clean' | 'threat' | 'unavailable' | 'error', threats, files, engine }
 * files — найденные файлы (см. describeDetections), только при status 'threat'.
 */
function scanPath(target) {
  const mp = process.platform === 'win32' ? findMpCmdRun() : null
  if (!mp) return Promise.resolve({ status: 'unavailable', threats: [], engine: '' })
  const engine = `Windows Defender${mp.version ? ' ' + mp.version : ''}`
  return new Promise((resolve) => {
    let out = ''
    let done = false
    const finish = (r) => { if (!done) { done = true; resolve({ ...r, engine }) } }
    let child
    try {
      child = spawn(mp.exe, ['-Scan', '-ScanType', '3', '-File', target, '-DisableRemediation'], { windowsHide: true })
    } catch {
      return finish({ status: 'unavailable', threats: [] })
    }
    const timer = setTimeout(() => { try { child.kill() } catch {} ; finish({ status: 'error', threats: [] }) }, SCAN_TIMEOUT_MS)
    child.stdout.on('data', (d) => { out += d })
    child.stderr.on('data', (d) => { out += d })
    child.on('error', () => { clearTimeout(timer); finish({ status: 'unavailable', threats: [] }) })
    child.on('close', (code) => {
      clearTimeout(timer)
      // 0 — угроз нет. Код 2 MpCmdRun возвращает и при найденных угрозах, и при ошибке Windows
      // ERROR_FILE_NOT_FOUND (0x80070002 — путь не найден): раньше любой код 2 считался угрозой,
      // и в каталог уходили «угрозы без названия» у файлов, которые у других игроков чистые.
      // Угроза — только если Защитник перечислил найденное.
      if (code === 0) return finish({ status: 'clean', threats: [] })
      const threats = parseThreats(out)
      const found = /found\s+([1-9]\d*)\s+threats?/i.test(out) || /LIST OF DETECTED THREATS/i.test(out)
      if (code === 2 && (threats.length > 0 || found)) {
        return describeDetections(parseDetections(out), target)
          .catch(() => [])
          .then((files) => finish({ status: 'threat', threats, files }))
      }
      if (code === 2) console.warn('[Defender] код 2 без списка угроз — считаю сбоем проверки:', out.trim().slice(-300))
      finish({ status: /0x800106ba|service|отключ|disabled/i.test(out) ? 'unavailable' : 'error', threats: [] })
    })
  })
}

/** SHA-256 файла (у папки — пусто: у раздачи из многих файлов единого хеша нет) */
function sha256File(target) {
  return new Promise((resolve) => {
    let stat
    try { stat = fs.statSync(target) } catch { return resolve('') }
    if (!stat.isFile()) return resolve('')
    const hash = crypto.createHash('sha256')
    fs.createReadStream(target)
      .on('data', (chunk) => hash.update(chunk))
      .on('end', () => resolve(hash.digest('hex')))
      .on('error', () => resolve(''))
  })
}

// ---------- журнал защиты ----------
//
// Проверка scanPath видит только файлы, которые лежат на диске. Если постоянная защита Windows
// уже удалила файл или поместила его в карантин (часто — прямо во время скачивания), проверка его
// не найдёт: файла нет. Об этом знает только журнал защиты (Get-MpThreatDetection — читается без
// прав администратора, ответ за 1–2 секунды).

// ThreatStatusID → что сделал Защитник
const JOURNAL_ACTIONS = {
  1: 'found', 2: 'cleaned', 3: 'quarantined', 4: 'removed', 5: 'allowed', 6: 'blocked',
  102: 'quarantine-failed', 103: 'remove-failed', 104: 'allow-failed', 105: 'abandoned', 107: 'block-failed',
}

function runPs(script, timeout = 15000) {
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout }, (err, stdout) => {
      resolve(err ? '' : String(stdout || '').trim())
    })
  })
}

/**
 * Записи журнала Защитника о файлах внутри dir, обнаруженных не раньше since (мс, 0 — все).
 * Итог: [{ file (путь относительно dir), threat, action, at (ISO), missing (файла больше нет) }].
 * Защитник отключён или журнал недоступен — пустой список.
 */
async function journal(dir, { since = 0 } = {}) {
  if (process.platform !== 'win32' || !dir) return []
  const root = path.resolve(dir).toLowerCase()
  const q = (s) => `'${String(s).replace(/'/g, "''")}'`
  const out = await runPs([
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    '$names = @{}; Get-MpThreat -ErrorAction SilentlyContinue | ForEach-Object { $names[[string]$_.ThreatID] = $_.ThreatName }',
    `$root = ${q(root)}`,
    '$res = @(); Get-MpThreatDetection -ErrorAction SilentlyContinue | ForEach-Object { $d = $_; foreach ($r in $d.Resources) {',
    // ресурс — «file:_C:\…», «containerfile:_C:\…\a.zip» или «C:\…»; файл внутри архива — «…\a.zip->b.exe»
    '  $f = ($r -replace "^[a-z]+:_", "") -replace "->.*$", ""',
    '  if ($f.ToLower() -eq $root -or $f.ToLower().StartsWith($root + "\\")) {',
    '    $res += [pscustomobject]@{ file = $f; threat = $names[[string]$d.ThreatID]; status = [int]$d.ThreatStatusID;',
    '      at = $d.InitialDetectionTime.ToUniversalTime().ToString("o"); missing = -not (Test-Path -LiteralPath $f) } } } }',
    '$res | ConvertTo-Json -Compress',
  ].join('\n'), 20000)
  if (!out) return []
  let list
  try { list = JSON.parse(out) } catch { return [] }
  const seen = new Set()
  return (Array.isArray(list) ? list : [list])
    .filter((x) => x?.file && (!since || Date.parse(x.at) >= since))
    .map((x) => ({
      file: path.relative(dir, x.file) || path.basename(x.file),
      threat: x.threat || '',
      action: JOURNAL_ACTIONS[x.status] || 'found',
      at: x.at || '',
      missing: !!x.missing,
    }))
    .filter((x) => {
      const k = `${x.file.toLowerCase()}|${x.threat}`
      if (seen.has(k)) return false
      seen.add(k)
      return true
    })
}

module.exports = { scanPath, sha256File, parseThreats, parseDetections, describeDetections, findMpCmdRun, journal }
