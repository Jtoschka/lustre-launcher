// qbittorrent.cjs — работа лаунчера с qBittorrent через Web API: встроенный клиент
// (qbManaged.cjs) или свой у пользователя, вход и сессия, торренты, порт и автонастройка
// Web UI, IPC настроек (qb-*). Вынесено из main.js без изменения поведения.
//
// Папки задаются в init(), а не при загрузке модуля: main.js импортирует модули до того,
// как переключит папку данных на %APPDATA%\LustreHub (app.setPath('userData')).
const { safeStorage } = require('electron')
const http = require('node:http')
const qbSetup = require('./qbSetup.cjs')
const qbManaged = require('./qbManaged.cjs')
const torrentScrape = require('./torrentScrape.cjs')
const { loadAppPaths, saveAppPaths, legacyDirs } = require('./installer.cjs')

const cfg = {
  saveDir: '',              // папка загрузок по умолчанию (в данных лаунчера)
  legacySaveDir: '',        // прежняя папка в %TEMP%: торренты пользователя могут лежать там
  profileDir: () => '',     // профиль встроенного qBittorrent
  getDownloadDir: () => '', // папка скачиваний, выбранная пользователем (или по умолчанию)
  onModeChanged: () => {},  // режим переключили — main сбрасывает свой список загрузок
}

/** Вызвать из main.js после выбора папки данных, до первого обращения к qBittorrent */
function init(options) {
  Object.assign(cfg, options)
}

// Порт веб-интерфейса qBittorrent — машинная настройка (app-paths.json).
// Лаунчер подключается к Web API по нему; после смены порта в настройках
// адрес пересчитывается автоматически (qbUrl вызывается на каждый запрос).
const DEFAULT_QB_WEB_PORT = 9091
function qbUrl() {
  if (qbIsManaged()) return `http://127.0.0.1:${loadAppPaths().qbManagedPort || qbManaged.DEFAULT_MANAGED_PORT}`
  const n = Number(loadAppPaths().qbWebPort)
  const port = Number.isInteger(n) && n >= 1 && n <= 65535 ? n : DEFAULT_QB_WEB_PORT
  return `http://localhost:${port}`
}

// Режим: встроенный qBittorrent (ставится с лаунчером) или свой, уже настроенный пользователем.
function qbIsManaged() {
  return loadAppPaths().qbMode !== 'external' && !!qbManaged.findManagedExe()
}

// --- qBittorrent Web API ---
let qbCookie = null

/** Есть ли активная сессия Web API (лаунчер уже подключался к qBittorrent) */
const hasSession = () => !!qbCookie

// Учётные данные Web UI: по умолчанию admin/adminadmin (дефолт qBittorrent).
// Сохранённые пользователем — в app-paths.json, пароль шифруется safeStorage
// (DPAPI Windows), в открытом виде на диске не лежит.
const QB_DEFAULT_CREDS = { user: 'admin', pass: 'adminadmin' }

function decryptQbPass(stored) {
  if (!stored.startsWith('enc:')) return stored
  try { return safeStorage.decryptString(Buffer.from(stored.slice(4), 'base64')) } catch { return '' }
}

function encryptQbPass(pass) {
  try {
    if (pass && safeStorage.isEncryptionAvailable()) return 'enc:' + safeStorage.encryptString(pass).toString('base64')
  } catch { /* без шифрования оставляем как есть — пароль localhost-сервиса */ }
  return pass
}

// Пароль встроенного qBittorrent создаётся один раз и пользователю не нужен
function managedQbPass() {
  const saved = decryptQbPass(String(loadAppPaths().qbManagedPass || ''))
  if (saved) return saved
  const pass = qbManaged.generatePassword()
  saveAppPaths({ qbManagedPass: encryptQbPass(pass) })
  return pass
}

function qbCreds() {
  return qbIsManaged() ? { user: qbManaged.MANAGED_USER, pass: managedQbPass() } : qbExternalCreds()
}

function qbExternalCreds() {
  let p = {}
  try { p = loadAppPaths() } catch { p = {} }
  const pass = decryptQbPass(String(p.qbWebPass || ''))
  return {
    user: String(p.qbWebUser || QB_DEFAULT_CREDS.user) || QB_DEFAULT_CREDS.user,
    pass: pass || QB_DEFAULT_CREDS.pass,
  }
}

function saveQbCreds(user, pass) {
  saveAppPaths({ qbWebUser: String(user || QB_DEFAULT_CREDS.user), qbWebPass: encryptQbPass(String(pass || '')) })
}

// Логин на конкретном порту; возвращает cookie либо null (без проброса ошибок)
async function qbLoginTo(port, user, pass, host = 'localhost') {
  return new Promise((resolve) => {
    const data = `username=${encodeURIComponent(user)}&password=${encodeURIComponent(pass)}`
    const req = http.request(`http://${host}:${port}/api/v2/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(data) },
      timeout: 3000,
    }, (res) => {
      const cookies = res.headers['set-cookie']
      res.resume()
      resolve(cookies && cookies[0] ? cookies[0].split(';')[0] : null)
    })
    req.on('error', () => resolve(null))
    req.on('timeout', () => { req.destroy(); resolve(null) })
    req.write(data)
    req.end()
  })
}

async function qbLogin() {
  const { user, pass } = qbCreds()
  const cookie = await qbLoginTo(Number(qbUrl().split(':').pop()), user, pass, qbIsManaged() ? '127.0.0.1' : 'localhost')
  if (!cookie) return false
  qbCookie = cookie
  return true
}

function qbRaw(path, method = 'GET', body = null) {
  return new Promise((resolve, reject) => {
    const headers = { 'Content-Type': 'application/x-www-form-urlencoded' }
    if (qbCookie) headers['Cookie'] = qbCookie

    let bodyStr = ''
    if (body) bodyStr = Object.entries(body).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&')
    if (bodyStr) headers['Content-Length'] = Buffer.byteLength(bodyStr)

    const req = http.request(`${qbUrl()}${path}`, { method, headers, timeout: 5000 }, (res) => {
      let data = ''
      res.on('data', (c) => data += c)
      res.on('end', () => {
        let parsed = data
        try { parsed = JSON.parse(data) } catch { /* текстовый ответ */ }
        resolve({ status: res.statusCode, data: parsed })
      })
    })
    req.on('error', reject)
    req.on('timeout', () => { req.destroy(); reject(new Error('timeout')) })
    if (bodyStr) req.write(bodyStr)
    req.end()
  })
}

// Сессия могла истечь, а опрос статуса идёт постоянно. Пробуем войти не чаще раза в 30 с:
// qBittorrent блокирует адрес после нескольких неудачных попыток подряд.
let qbLastRelogin = 0
async function qbRelogin() {
  if (Date.now() - qbLastRelogin < 30000) return false
  qbLastRelogin = Date.now()
  return qbLogin()
}

async function qbRequest(path, method = 'GET', body = null) {
  let res = await qbRaw(path, method, body)
  if (res.status === 403 && await qbRelogin()) res = await qbRaw(path, method, body)
  return res.data
}

// В Web API 2.11 (qBittorrent 5) pause/resume заменены на stop/start, старые адреса отвечают 404
async function qbPostAny(paths, body) {
  for (const p of paths) {
    const res = await qbRaw(p, 'POST', body)
    if (res.status !== 404) return res
  }
}

let qbManagedStarting = null
function ensureManagedQb() {
  if (!qbManagedStarting) {
    qbManagedStarting = startManagedQb().finally(() => { qbManagedStarting = null })
  }
  return qbManagedStarting
}

async function startManagedQb() {
  // Мог остаться от прошлого запуска лаунчера
  if (await qbLogin()) return true
  if (qbManaged.isManagedRunning()) {
    qbManaged.killManaged()
    await new Promise((r) => setTimeout(r, 800))
  }
  const profile = cfg.profileDir()
  const port = await qbManaged.pickPort(loadAppPaths().qbManagedPort)
  qbManaged.writeManagedConfig(profile, { port, pass: managedQbPass() })
  saveAppPaths({ qbManagedPort: port })
  qbManaged.startManaged(qbManaged.findManagedExe(), profile)

  const deadline = Date.now() + 30000
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 500))
    if (await qbLogin()) return true
  }
  return false
}

// Просим встроенный qBittorrent закрыться самому, чтобы он сохранил состояние торрентов
async function stopManagedQb() {
  const res = await qbRaw('/api/v2/app/shutdown', 'POST').catch(() => null)
  if (res?.status === 403 && await qbLogin()) await qbRaw('/api/v2/app/shutdown', 'POST').catch(() => {})
}

// Выход из лаунчера: встроенный qBittorrent должен закрыться вместе с ним, иначе он остаётся
// раздавать скрытно (так было после «Выход» в трее). Раньше лаунчер просил его закрыться, только
// если сам уже входил в Web API, и ждал ответа не дольше 1,5 с — после этого процесс лаунчера
// завершался, и недоотправленный запрос обрывался. Теперь: команда на останов (с повторным входом
// при 403), ожидание выхода самого процесса, а если он так и не закрылся — завершение принудительно.
const QB_EXIT_WAIT_MS = 6000 // + время на запрос: меньше 10 с принудительного выхода в updater.cjs

async function shutdownManagedQbForQuit() {
  if (!qbIsManaged() || !qbManaged.isManagedRunning()) return 'not-running'
  await Promise.race([stopManagedQb(), new Promise((r) => setTimeout(r, 2500))]).catch(() => {})
  const deadline = Date.now() + QB_EXIT_WAIT_MS
  while (Date.now() < deadline) {
    if (!qbManaged.isManagedRunning()) return 'stopped'
    await new Promise((r) => setTimeout(r, 400))
  }
  console.warn('[qB] встроенный qBittorrent не закрылся сам — завершаю принудительно')
  qbManaged.killManaged()
  return 'killed'
}

// Ответ 403 тоже приходит текстом, поэтому проверяем статус, а не тип ответа
async function ensureQb() {
  try {
    const res = await qbRaw('/api/v2/app/version')
    if (res.status === 200) return true
  } catch {}
  return qbIsManaged() ? ensureManagedQb() : qbLogin()
}

async function qbAddTorrent(magnet, savePath, opts = {}) {
  const ok = await ensureQb()
  if (!ok) {
    return { error: qbIsManaged()
      ? 'Не удалось запустить встроенный qBittorrent. Перезапустите лаунчер и попробуйте снова.'
      : 'Нет подключения к qBittorrent. Откройте Настройки → Хранилище и нажмите «Подключить» или «Настроить автоматически».' }
  }

  return new Promise((resolve) => {
    const boundary = '----LustreHub' + Date.now()
    const fields = {
      urls: magnet,
      savepath: savePath || cfg.saveDir,
      paused: opts.paused ? 'true' : 'false',
      root_folder: opts.rootFolder === false ? 'false' : 'true',
    }
    if (opts.tags) fields.tags = opts.tags
    // остановиться, как только придёт список файлов (обновление поверх установленной игры)
    if (opts.stopCondition) fields.stopCondition = opts.stopCondition

    let body = ''
    for (const [key, val] of Object.entries(fields)) {
      body += `--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${val}\r\n`
    }
    body += `--${boundary}--\r\n`

    const headers = {
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
      'Content-Length': Buffer.byteLength(body),
    }
    if (qbCookie) headers['Cookie'] = qbCookie

    const req = http.request(`${qbUrl()}/api/v2/torrents/add`, { method: 'POST', headers, timeout: 10000 }, (res) => {
      let data = ''
      res.on('data', (c) => data += c)
      res.on('end', async () => {
        if (data === 'Ok.') return resolve({ ok: true })
        // Повторное добавление qBittorrent отвергает, хотя торрент у него уже есть
        const h = magnetHash(magnet)
        const list = await qbRequest('/api/v2/torrents/info').catch(() => [])
        if (h && Array.isArray(list) && list.some((t) => String(t.hash || '').toLowerCase() === h)) {
          return resolve({ ok: true, existing: true, hash: h })
        }
        resolve({ error: 'qBittorrent не принял торрент. Проверьте папку загрузок и повторите.' })
      })
    })
    req.on('error', (e) => resolve({ error: e.message }))
    req.write(body)
    req.end()
  })
}

const QB_SEARCH_NOTICE_MS = 2 * 60 * 1000
const qbSearchingSince = new Map() // hash -> с какого момента торренту не у кого качать

const qbNormPath = (p) => String(p || '').replace(/\\/g, '/').toLowerCase()
const qbTags = (t) => String(t.tags || '').split(',').map((x) => x.trim())
const qbIsLauncherTorrent = (t) => !qbTags(t).includes('lustre-probe')
const qbHasLauncherTag = (t) => qbTags(t).some((x) => x === 'lustre' || x.startsWith('lustre-game-'))
const qbInLauncherFolder = (t) => [cfg.saveDir, cfg.legacySaveDir, cfg.getDownloadDir(), ...legacyDirs('legacyDownloadDirs')].some((d) => qbNormPath(t.save_path).startsWith(qbNormPath(d)))

// Один раз после обновления лаунчера: кто уже качал игры через свой qBittorrent, остаётся на нём,
// иначе его загрузки пропали бы из лаунчера. Все остальные переходят на встроенный.
async function qbDecideMode() {
  if (loadAppPaths().qbMode) return
  let mode = 'managed'
  try {
    const port = Number(loadAppPaths().qbWebPort) || DEFAULT_QB_WEB_PORT
    const list = await qbReadExternalTorrents(port)
    if (list.some((t) => qbIsLauncherTorrent(t) && (qbInLauncherFolder(t) || qbHasLauncherTag(t)))) mode = 'external'
  } catch { /* клиент пользователя не запущен — значит, ему не на чем продолжать */ }
  saveAppPaths({ qbMode: mode })
}

async function qbReadExternalTorrents(port) {
  const read = (cookie) => new Promise((resolve, reject) => {
    const req = http.get(`http://localhost:${port}/api/v2/torrents/info`, { headers: cookie ? { Cookie: cookie } : {}, timeout: 3000 }, (res) => {
      let data = ''
      res.on('data', (c) => data += c)
      res.on('end', () => {
        if (res.statusCode !== 200) return resolve(null)
        try { resolve(JSON.parse(data)) } catch { resolve(null) }
      })
    })
    req.on('error', reject)
    req.on('timeout', () => { req.destroy(); reject(new Error('timeout')) })
  })
  const open = await read()
  if (open) return open
  const { user, pass } = qbExternalCreds()
  const cookie = await qbLoginTo(port, user, pass)
  return (cookie && await read(cookie)) || []
}

async function qbGetTorrents() {
  try {
    const torrents = await qbRequest('/api/v2/torrents/info')
    if (!Array.isArray(torrents)) return []
    // Показываем только торренты, добавленные лаунчером (по тегу или по папке загрузок),
    // а не все записи пользователя из qBittorrent. Проверочные (probe) не показываем.
    const managed = qbIsManaged()
    const own = torrents.filter((t) => qbIsLauncherTorrent(t) && (managed || qbInLauncherFolder(t) || qbHasLauncherTag(t)))
    const now = Date.now()
    for (const hash of qbSearchingSince.keys()) if (!own.some((t) => t.hash === hash)) qbSearchingSince.delete(hash)
    return own.map(t => {
      const searching = qbManaged.torrentSearching(t)
      if (!searching) qbSearchingSince.delete(t.hash)
      else if (!qbSearchingSince.has(t.hash)) qbSearchingSince.set(t.hash, now)
      return {
      id: t.hash,
      // id игры в каталоге — из тега lustre-game-<id> (ставится при добавлении): по нему страница
      // игры находит свою загрузку и показывает прогресс
      gameId: Number(/(?:^|,)\s*lustre-game-(\d+)/.exec(t.tags || '')?.[1]) || 0,
      gameTitle: t.name,
      progress: t.progress,
      downloadSpeed: t.dlspeed,
      uploadSpeed: t.upspeed,
      downloaded: t.downloaded,
      totalSize: t.size,
      numPeers: t.num_seeds,
      status: qbManaged.torrentStatus(t.state, t.progress),
      error: qbManaged.torrentError(t.state),
      searching,
      searchingLong: searching && now - qbSearchingSince.get(t.hash) > QB_SEARCH_NOTICE_MS,
      path: t.save_path,
      eta: t.eta,
      ratio: t.ratio,
      }
    })
  } catch { return [] }
}

async function qbPauseTorrent(hash) { await qbPostAny(['/api/v2/torrents/stop', '/api/v2/torrents/pause'], { hashes: hash }) }
async function qbResumeTorrent(hash) { await qbPostAny(['/api/v2/torrents/start', '/api/v2/torrents/resume'], { hashes: hash }) }
// На время установки раздачи ставятся на паузу: торрент читал с того же диска 6–9 МБ/с, и на
// дешёвых SSD (после заполнения кэша запись падает до десятков МБ/с) установщик почти вставал.
// Учитываются вложенные установки; после последней возобновляем только то, что ставили на паузу мы.
const SEEDING_STATES = new Set(['uploading', 'stalledUP', 'forcedUP', 'queuedUP'])
let seedingPauseDepth = 0
let seedingPausedByInstall = []
async function pauseSeedingForInstall() {
  seedingPauseDepth++
  if (seedingPauseDepth > 1) return
  try {
    const list = await qbRequest('/api/v2/torrents/info')
    const hashes = (Array.isArray(list) ? list : []).filter((t) => SEEDING_STATES.has(t.state)).map((t) => t.hash)
    if (hashes.length) {
      await qbPauseTorrent(hashes.join('|'))
      seedingPausedByInstall = hashes
      console.log('[Install] раздачи на паузе на время установки:', hashes.length)
    }
  } catch { /* торрент-клиент не запущен — раздавать нечего */ }
}
async function resumeSeedingAfterInstall() {
  seedingPauseDepth = Math.max(0, seedingPauseDepth - 1)
  if (seedingPauseDepth > 0 || !seedingPausedByInstall.length) return
  const hashes = seedingPausedByInstall
  seedingPausedByInstall = []
  // удалённые за время установки (её же загрузка) торрент-клиент просто пропустит
  await qbResumeTorrent(hashes.join('|')).catch(() => {})
}

// Окно «Удалить загрузку» обещает стереть файлы: раньше они всегда оставались на диске
async function qbDeleteTorrent(hash, deleteFiles = false) { await qbRequest('/api/v2/torrents/delete', 'POST', { hashes: hash, deleteFiles: deleteFiles ? 'true' : 'false' }) }

// Извлекаем btih-хэш из magnet (hex или base32 -> hex)
function magnetHash(magnet) {
  const m = /xt=urn:btih:([a-zA-Z0-9]+)/i.exec(magnet || '')
  if (!m) return ''
  let h = m[1]
  // base32 (32 символа) -> hex (40 символов)
  if (h.length === 32 && /^[A-Z2-7a-z]+$/.test(h)) {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
    let bits = ''
    for (const ch of h.toUpperCase()) {
      const idx = alphabet.indexOf(ch)
      if (idx === -1) return h.toLowerCase()
      bits += idx.toString(2).padStart(5, '0')
    }
    let hex = ''
    for (let i = 0; i + 4 <= bits.length; i += 4) hex += parseInt(bits.slice(i, i + 4), 2).toString(16)
    if (hex.length === 40) return hex
  }
  return h.toLowerCase()
}


// qbTorrentsByMagnet — сопоставляет торренты qBittorrent с magnet-ссылками.
// Матчим по btih-хэшу (надёжнее, чем по полю magnet_uri, которое qB часто не хранит).
function qbTorrentsByMagnet(torrents, magnets) {
  const map = {}
  for (const magnet of magnets) {
    const h = magnetHash(magnet)
    if (!h) continue
    const t = torrents.find(x => String(x.hash || '').toLowerCase() === h || x.magnet_uri === magnet)
    if (t) map[magnet] = t
  }
  return map
}

// torrentHealthForMagnets — сиды и пиры для окна выбора источника.
// Цифры раздачи — прямым запросом scrape к трекерам (torrentScrape.cjs): в qBittorrent
// ничего не добавляется. Раньше раздача временно добавлялась в qB, и за ~9 секунд трекеры
// часто не успевали ответить — показывался «0», хотя раздача живая.
// Если раздача уже качается в qB, добавляем живые цифры подключённых сидов и пиров.
async function torrentHealthForMagnets(magnets) {
  const unique = [...new Set((magnets || []).filter(Boolean))].slice(0, 20)
  if (unique.length === 0) return {}
  const result = await torrentScrape.scrapeMagnets(unique).catch(() => ({}))
  if (qbCookie) { // qB уже запущен лаунчером — не поднимаем его ради проверки
    try {
      const list = await qbRequest('/api/v2/torrents/info')
      const known = Array.isArray(list) ? qbTorrentsByMagnet(list, unique) : {}
      for (const [magnet, t] of Object.entries(known)) {
        if (!result[magnet]) result[magnet] = { hash: magnetHash(magnet), seeds: 0, peers: 0, trackers: 0 }
        result[magnet].connected = { seeds: t.num_seeds || 0, peers: t.num_leechs || 0 }
      }
    } catch { /* qB недоступен — только данные трекеров */ }
  }
  return result
}

// --- Порт веб-интерфейса qBittorrent (настройки лаунчера) ---
// Лаунчер подключается к Web API по адресу из app-paths.json (qbWebPort).
// Поле в настройках меняет ИМЕННО порт веб-интерфейса («Веб-интерфейс» в qB),
// а не торрент-слуш-порт («Соединение») — их путать нельзя: равные порты рушат
// веб-сервер qB (вчерашняя история: listen=9091 перебил Web UI на 9091).
async function qbGetWebPort() {
  const out = {
    port: qbUrl().split(':').pop(),   // сохранённый порт лаунчера
    connected: false,
    webPort: null,     // фактический порт веб-интерфейса, как его видит qB
    listenPort: null,  // торрент-слуш-порт («Соединение») — только справка
  }
  try {
    const ok = await ensureQb()
    if (!ok) return out
    const pref = await qbRequest('/api/v2/app/preferences')
    if (pref && typeof pref === 'object') {
      out.connected = true
      out.webPort = Number(pref.web_ui_port) || null
      out.listenPort = Number(pref.listen_port) || null
    }
  } catch { /* qB недоступен — покажем только сохранённый порт */ }
  return out
}

async function qbSetWebPort(port) {
  const n = Number(port)
  if (!Number.isInteger(n) || n < 1 || n > 65535) {
    return { error: 'Порт должен быть целым числом от 1 до 65535' }
  }
  const ok = await ensureQb()
  if (!ok) return { error: 'qBittorrent недоступен. Запустите его с включённым Web UI.' }

  const pref = await qbRequest('/api/v2/app/preferences')
  if (!pref || typeof pref !== 'object') return { error: 'Не удалось прочитать настройки qBittorrent' }

  if (Number(pref.listen_port) === n) {
    return { error: `Порт ${n} занят торрент-слуш-портом qB (Настройки → Соединение). Веб-интерфейс должен быть на другом порту.` }
  }
  if (Number(pref.web_ui_port) === n && String(qbUrl()).endsWith(`:${n}`)) {
    return { port: n, listenPort: Number(pref.listen_port) || null, connected: true }
  }

  // Меняем порт веб-интерфейса: qB перезапускает свой веб-сервер на лету
  await qbRequest('/api/v2/app/setPreferences', 'POST', { json: JSON.stringify({ web_ui_port: n }) }).catch(() => {})
  qbCookie = null                 // сессия старого порта больше не действительна
  saveAppPaths({ qbWebPort: n })  // лаунчер запоминает новый адрес (qbUrl читает его)

  // Ждём ребинда и переподключаемся уже на новом порту
  let reconnected = false
  const deadline = Date.now() + 6000
  while (!reconnected && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 700))
    reconnected = await ensureQb().catch(() => false)
  }
  if (!reconnected) {
    return { error: `Настройки отправлены, но лаунчер не смог подключиться к localhost:${n}. Проверьте, что порт свободен.` }
  }
  const after = await qbRequest('/api/v2/app/preferences').catch(() => null)
  if (!after || typeof after !== 'object' || Number(after.web_ui_port) !== n) {
    return { error: `qBittorrent не применил порт (веб-интерфейс остался на ${after && after.web_ui_port})` }
  }
  return { port: n, listenPort: Number(after.listen_port) || null, connected: true }
}

// --- Подключение и автонастройка Web UI из лаунчера ---
// Чтобы пользователю не пришлось лезть в qBittorrent руками: пробуем сохранённый
// порт и типовые (9091 — наш дефолт, 8080 — дефолт свежего qB), при неудаче —
// полная автонастройка (остановить qB → включить Web UI и порт в ini → запустить).
async function qbConnect() {
  const configured = Number(qbUrl().split(':').pop())
  const candidates = [...new Set([configured, 9091, 8080].filter((p) => Number.isInteger(p) && p > 0 && p < 65536))]
  const { user, pass } = qbCreds()
  for (const port of candidates) {
    const cookie = await qbLoginTo(port, user, pass)
    if (!cookie) continue
    qbCookie = cookie
    if (port !== configured) saveAppPaths({ qbWebPort: port })
    const pref = await qbRequest('/api/v2/app/preferences').catch(() => null)
    return {
      connected: true,
      port,
      webPort: pref && typeof pref === 'object' ? Number(pref.web_ui_port) || null : null,
      listenPort: pref && typeof pref === 'object' ? Number(pref.listen_port) || null : null,
    }
  }
  return { connected: false, port: configured, webPort: null, listenPort: null }
}

async function qbAutoSetup(port) {
  const target = Number(port) || 9091
  const exe = qbSetup.findQbExe()
  if (!exe) return { error: 'Qbittorrent не установлен на этом компьютере.', notInstalled: true }

  const ini = qbSetup.findQbIni()
  const iniPath = ini.existing || ini.fallback
  if (!iniPath) return { error: 'Не удалось найти конфиг qBittorrent (qBittorrent.ini).' }

  // qB переписывает ini при выходе — правим только после полной остановки
  const stopped = await qbSetup.stopQb()
  if (!stopped) return { error: 'Не удалось остановить qBittorrent — закройте его и повторите.' }

  try {
    qbSetup.patchWebUiIni(iniPath, target, { enabled: true })
  } catch (err) {
    qbSetup.startQb(exe) // не оставляем пользователя без клиента
    return { error: `Не удалось изменить конфиг qBittorrent: ${err.message}` }
  }

  qbSetup.startQb(exe)

  const { user, pass } = qbCreds()
  const deadline = Date.now() + 25000
  let cookie = null
  while (!cookie && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 800))
    cookie = await qbLoginTo(target, user, pass)
  }
  if (!cookie) {
    return { error: `Qbittorrent запущен, но веб-интерфейс на порту ${target} не ответил за 25 с. Возможно, его блокирует брандмауэр.` }
  }
  qbCookie = cookie
  saveAppPaths({ qbWebPort: target })
  const pref = await qbRequest('/api/v2/app/preferences').catch(() => null)
  return {
    connected: true,
    port: target,
    webPort: pref && typeof pref === 'object' ? Number(pref.web_ui_port) || null : null,
    listenPort: pref && typeof pref === 'object' ? Number(pref.listen_port) || null : null,
  }
}

/** IPC настроек qBittorrent (Настройки → Хранилище) */
function registerIpc(ipcMain) {
  ipcMain.handle('qb-webport-get', async () => qbGetWebPort())
  ipcMain.handle('qb-webport-set', async (e, port) => qbSetWebPort(port))

  // Встроенный или свой qBittorrent (настройки → Хранилище)
  ipcMain.handle('qb-mode-get', async () => {
    const managed = qbIsManaged()
    const out = { mode: managed ? 'managed' : 'external', available: !!qbManaged.findManagedExe(), running: false, version: null, listenPort: null }
    if (!managed) return out
    // настройки не запускают qBittorrent: он стартует при первой загрузке
    const res = await qbRaw('/api/v2/app/version').catch(() => null)
    if (res?.status !== 200) return out
    const pref = await qbRequest('/api/v2/app/preferences').catch(() => null)
    return { ...out, running: true, version: res.data, listenPort: pref && typeof pref === 'object' ? Number(pref.listen_port) || null : null }
  })
  ipcMain.handle('qb-mode-set', async (e, mode) => {
    if (qbIsManaged() && mode === 'external') await stopManagedQb()
    saveAppPaths({ qbMode: mode === 'external' ? 'external' : 'managed' })
    qbCookie = null
    cfg.onModeChanged()
    return { mode: qbIsManaged() ? 'managed' : 'external' }
  })
  ipcMain.handle('qb-webconnect', async () => {
    try { return await qbConnect() } catch (err) { return { connected: false, error: err.message } }
  })
  ipcMain.handle('qb-autosetup', async (e, port) => {
    try { return await qbAutoSetup(port) } catch (err) { return { error: err.message } }
  })
  ipcMain.handle('qb-webcreds-get', async () => {
    let p = {}
    try { p = loadAppPaths() } catch { p = {} }
    const { user } = qbCreds()
    return { user, hasPassword: !!String(p.qbWebPass || '') }
  })
  ipcMain.handle('qb-webcreds-set', async (e, creds) => {
    const user = String((creds && creds.user) || '').trim() || QB_DEFAULT_CREDS.user
    const pass = String((creds && creds.pass) || '')
    saveQbCreds(user, pass)
    qbCookie = null
    try { return await qbConnect() } catch (err) { return { connected: false, error: err.message } }
  })
}

module.exports = {
  init,
  registerIpc,
  hasSession,
  qbIsManaged,
  qbRequest,
  qbAddTorrent,
  qbGetTorrents,
  qbPauseTorrent,
  qbResumeTorrent,
  qbDeleteTorrent,
  qbDecideMode,
  ensureManagedQb,
  stopManagedQb,
  shutdownManagedQbForQuit,
  pauseSeedingForInstall,
  resumeSeedingAfterInstall,
  magnetHash,
  torrentHealthForMagnets,
}
