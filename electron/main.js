import { app, BrowserWindow, ipcMain, net, nativeImage, shell, dialog, globalShortcut, session, desktopCapturer, Notification, safeStorage, clipboard, powerMonitor } from 'electron'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import os from 'node:os'
import fs from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import crypto from 'node:crypto'
import { exec } from 'node:child_process'
import qbManaged from './qbManaged.cjs'
import qb from './qbittorrent.cjs'
import overlay from './overlay.cjs'
import keyHook from './keyHook.cjs'
import updater from './updater.cjs'
import storage from './storage.cjs'
import gameMove from './gameMove.cjs'
import windows from './windows.cjs'
import powershell from './powershell.cjs'
import hosts from './hosts.cjs'
import defender from './defender.cjs'
import cloudSaves from './cloudSaves.cjs'
import uninstallEntry from './uninstallEntry.cjs'
import achievements from './achievements.cjs'
import crackCheck from './crackCheck.cjs'
import crackApply from './crackApply.cjs'
import emuConfig from './emuConfig.cjs'
import shortcuts from './shortcuts.cjs'
import { File as MegaFile } from 'megajs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// --- Безопасность окон и IPC ---
// У окон лаунчера есть preload (window.electron): установка, запуск и удаление игр,
// загрузка файлов. Раньше обычная ссылка (например, в описании игры) уводила само окно
// на чужой сайт вместе с preload — и сайт мог скачать и запустить файл. Теперь:
//   - окно может показывать только страницы самого лаунчера (dist/ или dev-сервер),
//     внешние ссылки открываются в системном браузере;
//   - новые окна через window.open/target=_blank не создаются (внешнее — в браузер);
//   - IPC принимается только от страниц лаунчера.
const DIST_DIR = path.normalize(path.join(__dirname, '../dist')).toLowerCase()
function isAppUrl(raw) {
  if (typeof raw !== 'string' || !raw) return false
  const dev = process.env.VITE_DEV_SERVER_URL
  if (dev && raw.startsWith(dev)) return true
  try {
    const u = new URL(raw)
    if (u.protocol !== 'file:') return false
    return path.normalize(fileURLToPath(u)).toLowerCase().startsWith(DIST_DIR)
  } catch {
    return false
  }
}
const openExternalSafe = (url) => {
  if (/^https?:\/\//i.test(String(url || ''))) shell.openExternal(url).catch(() => {})
}
// Окна, которым можно ходить по чужим сайтам (вход через OAuth, без preload)
const externalContents = new WeakSet()
// Инструменты разработчика — только в dev-режиме и в сборке для персонала: в обычном релизе
// окно DevTools (Ctrl+Shift+I и т. п.) закрывается сразу после открытия
const devToolsAllowed = !app.isPackaged || updater.buildFlavor() === 'staff'
app.on('web-contents-created', (_e, contents) => {
  if (!devToolsAllowed) contents.on('devtools-opened', () => contents.closeDevTools())
  contents.setWindowOpenHandler(({ url }) => {
    openExternalSafe(url)
    return { action: 'deny' }
  })
  contents.on('will-navigate', (e, url) => {
    // окно входа через OAuth (без preload) ходит по сайтам провайдера — ему можно
    if (externalContents.has(contents)) return
    if (!isAppUrl(url)) {
      e.preventDefault()
      openExternalSafe(url)
    }
  })
  contents.on('will-attach-webview', (e) => e.preventDefault())
})
function trustedSender(e) {
  return isAppUrl(e?.senderFrame?.url || '')
}
{
  const handle = ipcMain.handle.bind(ipcMain)
  ipcMain.handle = (channel, fn) => handle(channel, (e, ...args) => {
    if (!trustedSender(e)) throw new Error('untrusted IPC sender')
    return fn(e, ...args)
  })
  const on = ipcMain.on.bind(ipcMain)
  ipcMain.on = (channel, fn) => on(channel, (e, ...args) => {
    if (!trustedSender(e)) return undefined
    return fn(e, ...args)
  })
}
// --- Защищённое хранилище (токены доверенных устройств) ---
// Значения шифруются системой (DPAPI в Windows): файл не расшифровать под другим
// пользователем или на другом компьютере. Раньше токены лежали в localStorage,
// «зашифрованные» ключом, который был зашит прямо в код лаунчера.
const SECURE_STORE_FILE = () => path.join(app.getPath('userData'), 'secure-store.json')
function readSecureStore() {
  try { return JSON.parse(fs.readFileSync(SECURE_STORE_FILE(), 'utf8')) || {} } catch { return {} }
}
function writeSecureStore(data) {
  try { fs.writeFileSync(SECURE_STORE_FILE(), JSON.stringify(data), { encoding: 'utf8', mode: 0o600 }) } catch (e) { console.error('[secure-store] write:', e) }
}
function sealValue(text) {
  if (safeStorage.isEncryptionAvailable()) return 'enc:' + safeStorage.encryptString(text).toString('base64')
  return 'raw:' + Buffer.from(text, 'utf8').toString('base64')
}
function openValue(sealed) {
  if (typeof sealed !== 'string') return null
  try {
    if (sealed.startsWith('enc:')) return safeStorage.decryptString(Buffer.from(sealed.slice(4), 'base64'))
    if (sealed.startsWith('raw:')) return Buffer.from(sealed.slice(4), 'base64').toString('utf8')
  } catch { /* повреждено или чужой пользователь Windows */ }
  return null
}
const SECURE_KEY_RE = /^[\w.-]{1,64}$/
ipcMain.on('secure-store:get', (e, key) => {
  if (!SECURE_KEY_RE.test(String(key))) { e.returnValue = null; return }
  e.returnValue = openValue(readSecureStore()[key])
})
ipcMain.on('secure-store:set', (e, key, value) => {
  if (!SECURE_KEY_RE.test(String(key)) || typeof value !== 'string' || value.length > 100000) { e.returnValue = false; return }
  const data = readSecureStore()
  data[key] = sealValue(value)
  writeSecureStore(data)
  e.returnValue = true
})
ipcMain.on('secure-store:remove', (e, key) => {
  const data = readSecureStore()
  delete data[String(key)]
  writeSecureStore(data)
  e.returnValue = true
})

// .exe, выбранные пользователем в диалоге «Указать exe» (set-game-exe принимает только их
// или файлы внутри папки игры — не произвольный путь от рендерера)
const pickedExePaths = new Set()
app.setAppUserModelId('com.lustrehub.lustre-frontend')
app.setName('Lustre')

// Иконка приложения: многослойный .ico (16–256 px) — иначе панель задач Windows
// может показывать дефолтную иконку electron. Запасной вариант — 512px PNG.
const APP_ICON = (() => {
  const ico = path.join(__dirname, '../build/icon.ico')
  const png = path.join(__dirname, '../build/icon.png')
  return fs.existsSync(ico) ? ico : png
})()

// --- Папка данных лаунчера: %APPDATA%\LustreHub ---
// Без этой строки Electron берёт name из package.json (lustre-frontend).
// Фиксируем читаемое имя и один раз переносим старые данные (реестр игр,
// localStorage с сессией, кэши) — перенос идёт до первого getPath('userData'),
// поэтому Chromium и installer.cjs увидят уже новую папку.
const USER_DATA_DIR = path.join(app.getPath('appData'), 'LustreHub')
const LEGACY_USER_DATA_DIR = path.join(app.getPath('appData'), 'lustre-frontend')
app.setPath('userData', USER_DATA_DIR)
try {
  if (!fs.existsSync(USER_DATA_DIR) && fs.existsSync(LEGACY_USER_DATA_DIR)) {
    fs.renameSync(LEGACY_USER_DATA_DIR, USER_DATA_DIR)
    console.log('[Main] папка данных перенесена:', LEGACY_USER_DATA_DIR, '->', USER_DATA_DIR)
  }
} catch (err) {
  // Например, старый лаунчер ещё запущен и держит папку — работаем в старой
  // папке до следующего старта, данные не теряем.
  console.error('[Main] не удалось перенести папку данных:', err)
  if (fs.existsSync(LEGACY_USER_DATA_DIR)) app.setPath('userData', LEGACY_USER_DATA_DIR)
}

// не даём необработанным исключениям ронять main-процесс
process.on('uncaughtException', (err) => {
  console.error('[Main] uncaught exception:', err)
})
process.on('unhandledRejection', (err) => {
  console.error('[Main] unhandled rejection:', err)
})

// --- Deep links (lustre://) ---
// Пример: lustre://game/123 — открыть игру в лаунчере.
// Ссылку может прислать кто угодно (сайт, сообщение), поэтому открываются только разделы из
// списка ниже: админка, настройки и служебные окна по внешней ссылке недоступны.
const DEEP_LINK_SECTIONS = new Set([
  'games', 'store', 'library', 'community', 'profile', 'friends', 'news', 'subscriptions',
  'payment', 'shop', 'cosmetics', 'support', 'legal', 'privacy', 'subscriber-agreement', 'downloads', 'activity',
])

function deepLinkToRoute(rawUrl) {
  try {
    const u = new URL(rawUrl)
    if (u.protocol !== 'lustre:') return null
    const host = u.hostname.toLowerCase()
    const segments = u.pathname.split('/').filter(Boolean)
    const gameId = u.searchParams.get('game') || segments[0]
    if (host === 'game' || host === 'games' || host === 'install') {
      return gameId && /^\d+$/.test(gameId) ? `/games/${gameId}` : '/store'
    }
    const route = host ? `/${host}${u.pathname}${u.search}` : '/' + segments.join('/') + u.search
    const first = route.split(/[/?#]/)[1] || ''
    // обходы вида «..», «//» и обратные слэши — не наши ссылки
    if (!DEEP_LINK_SECTIONS.has(first) || /\.\.|\/\/|\\/.test(route)) return '/'
    return route
  } catch {
    return null
  }
}

function extractDeepLink(argv) {
  if (!Array.isArray(argv)) return null
  return argv.find((a) => typeof a === 'string' && a.startsWith('lustre://')) || null
}

// navigateInMain (открыть маршрут в главном окне) — electron/windows.cjs

function handleDeepLink(url) {
  const route = deepLinkToRoute(url)
  if (route) navigateInMain(route)
}

// Одно окно приложения: вторая ссылка/запуск передаётся в текущий процесс
const gotSingleInstanceLock = app.requestSingleInstanceLock()
if (!gotSingleInstanceLock) {
  app.quit()
} else {
  app.on('second-instance', (_event, argv) => {
    const url = extractDeepLink(argv)
    if (url) handleDeepLink(url)
    else if (!argv.includes('--hidden') && mainWindow && !mainWindow.isDestroyed()) {
      // повторный запуск из меню «Пуск» — показываем уже открытое окно
      mainWindow.show()
      mainWindow.focus()
    }
  })
}

// macOS: ссылки приходят событием
app.on('open-url', (event, url) => {
  event.preventDefault()
  handleDeepLink(url)
})

let mainWindow = null, isQuitting = false

// --- Окна и трей — electron/windows.cjs ---
windows.init({
  getMainWindow: () => mainWindow,
  setMainWindow: (w) => { mainWindow = w },
  appIcon: APP_ICON,
  externalContents,
  isQuitting: () => isQuitting,
  quit: () => { isQuitting = true; app.quit() },
  onMainShown: () => kickStatusPolling(),
})
windows.registerIpc(ipcMain)
const { createWindow, createTray, navigateInMain } = windows

const qbProfileDir = () => path.join(app.getPath('userData'), 'qbittorrent')
// Папка загрузок по умолчанию — в данных лаунчера: из временной папки Windows
// очистка диска могла удалить ещё не установленные игры.
const QB_SAVE_PATH = path.join(app.getPath('userData'), 'downloads').replace(/\\/g, '/')
fs.mkdirSync(QB_SAVE_PATH, { recursive: true })
// Прежняя папка: торренты в клиенте пользователя могут продолжать лежать там
const LEGACY_QB_SAVE_PATH = path.join(os.tmpdir(), 'LustreHub', 'downloads').replace(/\\/g, '/')

// --- qBittorrent: Web API, встроенный клиент, настройки — electron/qbittorrent.cjs ---
qb.init({
  saveDir: QB_SAVE_PATH,
  legacySaveDir: LEGACY_QB_SAVE_PATH,
  profileDir: qbProfileDir,
  getDownloadDir: () => downloadDirOrDefault(),
  onModeChanged: () => { lastQbList = [] },
})
qb.registerIpc(ipcMain)
const {
  qbIsManaged, qbRequest, qbAddTorrent, qbGetTorrents, qbPauseTorrent, qbResumeTorrent, qbDeleteTorrent,
  qbDecideMode, ensureManagedQb, pauseSeedingForInstall, resumeSeedingAfterInstall,
  magnetHash, torrentHealthForMagnets,
} = qb

// Обновление раздачи поверх установленной игры (докачка только изменённых файлов) — electron/torrentInPlace.cjs
torrentInPlace.init({
  qbRequest: (...a) => qbRequest(...a),
  qbResumeTorrent: (h) => qbResumeTorrent(h),
  loadRegistry: () => installerModule.loadRegistry(),
  saveRegistry: (list) => installerModule.saveRegistry(list),
  dataFile: path.join(app.getPath('userData'), 'torrent-inplace.json'),
})

// --- ИГРОВОЙ ОВЕРЛЕЙ и уведомления — electron/overlay.cjs ---
// Подключается здесь, выше всех мест использования: импортированные имена — const, а не
// объявления функций, и не поднимаются в начало файла.
overlay.init({ getMainWindow: () => mainWindow })
overlay.registerIpc(ipcMain)
const { onGameStarted, onGameExited, showGameToast, showLauncherToast } = overlay

// --- Автообновление — electron/updater.cjs (подключение здесь по той же причине, что и выше) ---
updater.init({
  getMainWindow: () => mainWindow,
  appIcon: APP_ICON,
  isBusy: () => launcherBusy(),
  isQuitting: () => isQuitting,
  setQuitting: (v) => { isQuitting = v },
})
updater.registerIpc(ipcMain)
const { initAutoUpdates, maybeInstallUpdate } = updater

// --- Хранилище — electron/storage.cjs ---
storage.init({ getMainWindow: () => mainWindow, getDownloadDir: () => downloadDirOrDefault() })
storage.registerIpc(ipcMain)
gameMove.registerIpc(ipcMain)
const { markStorageSetupForExistingUsers } = storage
const { runPs } = powershell

// Register torrent handlers
// Название игры из каталога для скачиваний (ключ — хеш раздачи): имя раздачи бывает любым
// («stardew_valley_78674»), а при установке нужно показывать настоящее название
const downloadTitlesFile = () => path.join(app.getPath('userData'), 'download-titles.json')
function loadDownloadTitles() {
  try { return JSON.parse(fs.readFileSync(downloadTitlesFile(), 'utf8')) || {} } catch { return {} }
}
function rememberDownloadTitle(hash, title) {
  const key = String(hash || '').toLowerCase()
  const value = String(title || '').trim().slice(0, 200)
  if (!/^[0-9a-f]{40}$/.test(key) || !value) return
  const all = loadDownloadTitles()
  all[key] = value
  // храним последние 300 записей
  const keys = Object.keys(all)
  for (const k of keys.slice(0, Math.max(0, keys.length - 300))) delete all[k]
  try { fs.writeFileSync(downloadTitlesFile(), JSON.stringify(all)) } catch { /* не критично */ }
}

ipcMain.handle('torrent-add', async (event, { magnetURI, gameId, gameTitle, inPlaceOf }) => {
  console.log('[Torrent] add:', gameTitle)
  // каталожный id кладём в тег торрента — при установке он станет catalogId
  // для учёта наигранного времени
  const catalogId = Number(gameId) || 0
  // обновление установленной игры: сначала только список файлов, потом решаем, качать ли поверх
  const inPlaceEntry = inPlaceOf ? loadRegistry().find((g) => g.id === inPlaceOf && g.installPath) : null
  const result = await qbAddTorrent(magnetURI, downloadDirOrDefault(), {
    tags: catalogId > 0 ? `lustre,lustre-game-${catalogId}` : 'lustre',
    ...(inPlaceEntry ? { stopCondition: 'MetadataReceived' } : {}),
  })
  // Ошибка (например, qBittorrent не подключён) уходит в рендерер —
  // GameActions показывает её диалогом, без молчаливого перехода в пустые «Загрузки»
  if (result.error) return result
  if (result.existing) await qbResumeTorrent(result.hash).catch(() => {}) // запрошен заново — значит, нужен
  else if (inPlaceEntry) {
    const h = magnetHash(magnetURI)
    if (h) void torrentInPlace.prepareInPlace(h, inPlaceEntry.id)
    else await qbResumeTorrent(magnetURI).catch(() => {})
  }
  rememberDownloadTitle(result.hash || magnetHash(magnetURI), gameTitle)
  startStatusPolling()
  return { id: magnetURI, info: { gameTitle } }
})
ipcMain.handle('torrent-pause', async (e, id) => {
  if (httpDownloads.has(id)) { httpPause(id); return }
  await qbPauseTorrent(id)
})
ipcMain.handle('torrent-resume', async (e, id) => {
  if (httpDownloads.has(id)) { httpResume(id); return }
  await qbResumeTorrent(id)
})
ipcMain.handle('torrent-remove', async (e, { id, deleteFiles }) => {
  if (httpDownloads.has(id)) { httpRemove(id, deleteFiles); return }
  // обновление поверх: файлы торрента — это установленная игра, их не удаляем никогда
  if (torrentInPlace.getRecord(id)) { await qbDeleteTorrent(id, false); torrentInPlace.forget(id); return }
  await qbDeleteTorrent(id, deleteFiles === true)
})
ipcMain.handle('torrent-list', async () => [...httpList(), ...(await qbGetTorrents())])
// Названия игр из каталога по хешу раздачи (для списка загрузок на телефоне)
ipcMain.handle('download-titles', () => loadDownloadTitles())
ipcMain.handle('torrent-health', async (e, magnets) => torrentHealthForMagnets(magnets))
ipcMain.handle('http-download-start', async (e, opts) => httpDownloadStart(opts || {}))
ipcMain.on('http-relink', (e, { id, url } = {}) => httpRelink(id, url))

let statusInterval = null
let lastQbList = []

// Объединённый список загрузок: HTTP (Direct/Pixeldrain) + торренты qBittorrent
async function broadcastDownloads() {
  if (!mainWindow || mainWindow.isDestroyed()) return
  mainWindow.webContents.send('torrent-updates', [...httpList(), ...lastQbList])
  maybeInstallUpdate() // если ждалось обновление — ставим, когда качать больше нечего
}

// Опрос qBittorrent. Раньше — каждые 2 секунды всегда, даже без загрузок и со свёрнутым окном:
// qBittorrent собирал список, лаунчер пересылал его в окно, и окно перерисовывалось.
// Теперь частота зависит от обстановки, а одинаковый список повторно не отправляется.
let lastSentDownloads = ''
function statusPollDelay() {
  const visible = !!mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && !mainWindow.isMinimized()
  const active = lastQbList.some((t) => t.status === 'downloading' || t.status === 'moving') ||
    httpList().some((d) => d.status === 'downloading')
  if (!visible) return 15000
  return active ? 2000 : 6000
}

let statusTick = null
// окно развернули из трея или свёрнутого состояния — обновить список сразу, не дожидаясь 15 секунд
function kickStatusPolling() {
  if (!statusInterval || !statusTick) return
  clearTimeout(statusInterval)
  statusInterval = setTimeout(statusTick, 200)
}

function startStatusPolling() {
  if (statusInterval) return
  const tick = statusTick = async () => {
    try {
      lastQbList = await qbGetTorrents()
      if (mainWindow && !mainWindow.isDestroyed()) {
        const list = [...httpList(), ...lastQbList]
        const json = JSON.stringify(list)
        if (json !== lastSentDownloads) {
          lastSentDownloads = json
          mainWindow.webContents.send('torrent-updates', list)
        }
      }
    } catch {}
    statusInterval = setTimeout(tick, statusPollDelay())
  }
  statusInterval = setTimeout(tick, 2000)
}

// ============================================================
// HTTP-загрузки (Direct / Pixeldrain) — собственный менеджер
// ============================================================
const HTTP_DIR = path.join(QB_SAVE_PATH, 'http').replace(/\\/g, '/')
fs.mkdirSync(HTTP_DIR, { recursive: true })

// Эффективная папка скачиваний: выбранная пользователем (см. Хранилище в
// настройках) или папка по умолчанию. Торренты и HTTP-загрузки используют
// одну и ту же папку, если пользователь задал свою.
function downloadDirOrDefault() {
  return folderOnDrive('downloadDrive') || QB_SAVE_PATH
}
function httpDirOrDefault() {
  const onDrive = folderOnDrive('downloadDrive')
  return onDrive ? path.join(onDrive, 'http') : HTTP_DIR
}

const httpDownloads = new Map() // id -> запись загрузки
const httpHandles = new Map()   // id -> { req, aborted }
let activeInstalls = 0          // сколько установок идёт прямо сейчас (guard обновлений)

// Ссылка для скачивания: Pixeldrain — прямой поток API (папка — zip), остальное как есть.
// MEGA, MediaFire и сервисы без API разбираются отдельно (electron/hosts.cjs).
function resolveSourceUrl(url, kind) {
  if (!url) return ''
  if (hosts.hostKind(url, kind) === 'pixeldrain') return hosts.pixeldrainUrl(url)
  return url
}

function pickFilename(url, headers) {
  const cd = headers && headers['content-disposition']
  if (cd) {
    const m = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(cd)
    if (m && m[1]) { try { return decodeURIComponent(m[1]) } catch { return m[1] } }
  }
  try {
    const base = decodeURIComponent(path.basename(new URL(url).pathname))
    if (base && base !== '/') return base
  } catch {}
  return 'download.bin'
}

// Магические байты архивов. Нужно, когда хостинг отдаёт файл без расширения
// в URL и без понятного Content-Type (у itch.io CDN это application/octet-stream),
// но содержимое — настоящий архив (проверено на Factorial Omega: 50 4B 03 04).
function archiveExtFromMagic(buf) {
  if (!buf || buf.length < 4) return ''
  if (buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) return '.zip' // PK.. 
  if (buf[0] === 0x52 && buf[1] === 0x61 && buf[2] === 0x72 && buf[3] === 0x21) return '.rar' // Rar!
  if (buf.length >= 6 && buf[0] === 0x37 && buf[1] === 0x7a && buf[2] === 0xbc && buf[3] === 0xaf && buf[4] === 0x27 && buf[5] === 0x1c) return '.7z'
  if (buf[0] === 0x1f && buf[1] === 0x8b) return '.gz'
  return ''
}

// Дописать расширение скачанному файлу, если оно неизвестно (по магическим байтам).
function ensureArchiveExtension(rec) {
  try {
    if (!rec || !rec.filePath || !fs.existsSync(rec.filePath)) return
    if (rec.fileName && path.extname(rec.fileName)) return
    const fd = fs.openSync(rec.filePath, 'r')
    const head = Buffer.alloc(16)
    let n = 0
    try { n = fs.readSync(fd, head, 0, 16, 0) } finally { fs.closeSync(fd) }
    const ext = archiveExtFromMagic(head.subarray(0, n))
    if (!ext) return
    const next = rec.filePath + ext
    fs.renameSync(rec.filePath, next)
    rec.filePath = next
    rec.fileName = `${rec.fileName || 'download'}${ext}`
  } catch { /* ignore */ }
}

function httpList() {
  return [...httpDownloads.values()].map(d => ({
    id: d.id,
    gameId: d.gameId,
    gameTitle: d.gameTitle,
    magnetURI: d.url,
    progress: d.totalSize > 0 ? Math.min(1, d.downloaded / d.totalSize) : 0,
    downloadSpeed: d.downloadSpeed,
    uploadSpeed: 0,
    downloaded: d.downloaded,
    totalSize: d.totalSize,
    numPeers: 0,
    status: d.status,
    error: d.error || undefined,
    waiting: !!d.waiting,
    path: d.filePath || '',
    files: [],
    addedAt: d.addedAt,
    eta: d.eta || 0,
    kind: d.kind,
    source: 'http',
  }))
}

// Повторы после обрыва: пока сети нет, ждём сколько потребуется и попытки не считаем
const HTTP_RETRY_DELAYS = [2000, 5000, 10000, 20000, 30000]
const HTTP_RETRY_OFFLINE_DELAY = 5000
const HTTP_RETRY_MAX = 40
// Ссылка CDN могла протухнуть за время обрыва — такие ответы лечатся новой ссылкой
const HTTP_LINK_EXPIRED = [401, 403, 404, 410]
const HTTP_RELINK_MAX = 3

// Докачиваем от реального размера файла: счётчик полученных байт включает и те,
// что не успели записаться на диск в момент обрыва
function httpFileSize(rec) {
  try { return rec.filePath ? fs.statSync(rec.filePath).size : 0 } catch { return 0 }
}

function httpFail(id, message) {
  const rec = httpDownloads.get(id)
  if (!rec) return
  rec.status = 'error'
  rec.error = message
  rec.waiting = false
  rec.downloadSpeed = 0
  rec.eta = 0
  httpHandles.delete(id)
  broadcastDownloads()
}

function httpRetryLater(id, reason) {
  const rec = httpDownloads.get(id)
  httpHandles.delete(id)
  if (!rec || rec.status !== 'downloading') return
  const online = net.isOnline()
  if (online) rec.retries = (rec.retries || 0) + 1
  if ((rec.retries || 0) > HTTP_RETRY_MAX) {
    httpFail(id, reason || 'Не удалось возобновить загрузку')
    return
  }
  rec.waiting = true
  rec.downloadSpeed = 0
  rec.eta = 0
  clearTimeout(rec.retryTimer)
  const delay = online
    ? HTTP_RETRY_DELAYS[Math.min(rec.retries - 1, HTTP_RETRY_DELAYS.length - 1)]
    : HTTP_RETRY_OFFLINE_DELAY
  rec.retryTimer = setTimeout(() => {
    rec.retryTimer = null
    if (httpDownloads.get(id) === rec && rec.status === 'downloading') startHttpRequest(id)
  }, delay)
  broadcastDownloads()
}

// Просим у главного окна свежую ссылку (её выдаёт бэкенд по странице игры на itch.io)
function httpRequestRelink(id, rec) {
  if (!rec.refreshFrom || (rec.relinks || 0) >= HTTP_RELINK_MAX || !mainWindow || mainWindow.isDestroyed()) return false
  rec.relinks = (rec.relinks || 0) + 1
  rec.waiting = true
  rec.downloadSpeed = 0
  httpHandles.delete(id)
  mainWindow.webContents.send('http-link-expired', { id, page: rec.refreshFrom, filename: rec.hintName })
  broadcastDownloads()
  return true
}

function startHttpRequest(id) {
  const rec = httpDownloads.get(id)
  if (!rec || httpHandles.has(id)) return
  if (rec.engine === 'mega') return startMegaRequest(id)
  if (rec.engine === 'browser') return
  // MediaFire: сначала берём ссылку на файл со страницы
  if (rec.needsResolve && rec.pageUrl) {
    const pending = { req: { destroy() {} }, aborted: false }
    httpHandles.set(id, pending)
    rec.status = 'downloading'
    rec.waiting = true
    broadcastDownloads()
    hosts.resolveMediafire(rec.pageUrl).then((direct) => {
      if (pending.aborted || httpDownloads.get(id) !== rec) return
      httpHandles.delete(id)
      rec.url = direct
      rec.needsResolve = false
      startHttpRequest(id)
    }, (err) => {
      if (pending.aborted) return
      httpHandles.delete(id)
      if (net.isOnline()) httpFail(id, err.message)
      else httpRetryLater(id, err.message)
    })
    return
  }
  const url = rec.url
  const offset = httpFileSize(rec)
  rec.status = 'downloading'
  rec.error = null
  const headers = { 'User-Agent': 'LustreLauncher/1.0' }
  if (offset > 0) headers['Range'] = `bytes=${offset}-`

  const handle = { req: null, aborted: false }
  httpHandles.set(id, handle)

  const make = (u, redirects) => {
    const lib = u.startsWith('https:') ? https : http
    const req = lib.get(u, { headers, timeout: 30000 }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects < 6) {
        res.resume()
        return make(new URL(res.headers.location, u).toString(), redirects + 1)
      }
      if (res.statusCode === 416) {
        // Файл уже скачан целиком (обрыв пришёлся на самый конец) или на сервере он сменился
        res.resume()
        const m = /bytes \*\/(\d+)/.exec(res.headers['content-range'] || '')
        httpHandles.delete(id)
        if (m && Number(m[1]) === offset) {
          rec.totalSize = offset
          rec.downloaded = offset
          ensureArchiveExtension(rec)
          rec.status = 'completed'
          rec.waiting = false
          broadcastDownloads()
        } else {
          fs.promises.rm(rec.filePath, { force: true }).catch(() => {}).then(() => startHttpRequest(id))
        }
        return
      }
      if (res.statusCode === 429 || res.statusCode >= 500) {
        res.resume()
        httpRetryLater(id, `HTTP ${res.statusCode}`)
        return
      }
      if (res.statusCode >= 400) {
        res.resume()
        if (HTTP_LINK_EXPIRED.includes(res.statusCode) && httpRequestRelink(id, rec)) return
        // ссылка MediaFire устарела — берём новую со страницы файла
        if (HTTP_LINK_EXPIRED.includes(res.statusCode) && rec.pageUrl && (rec.relinks || 0) < HTTP_RELINK_MAX) {
          rec.relinks = (rec.relinks || 0) + 1
          rec.needsResolve = true
          httpHandles.delete(id)
          startHttpRequest(id)
          return
        }
        httpFail(id, `HTTP ${res.statusCode}`)
        return
      }
      const partial = res.statusCode === 206
      // Сервер вернул не тот кусок — дописывать нельзя, файл будет битым. Качаем заново
      const range = /bytes (\d+)-/.exec(res.headers['content-range'] || '')
      if (partial && range && Number(range[1]) !== offset) {
        res.destroy()
        handle.aborted = true
        httpHandles.delete(id)
        fs.promises.rm(rec.filePath, { force: true }).catch(() => {}).then(() => startHttpRequest(id))
        return
      }
      // CDN itch.io отдаёт настоящее имя файла с расширением
      // (Content-Disposition: attachment; filename="factorial-omega-win-64.zip"),
      // а имя из резолва иногда приходит без расширения ("PC(Windows) - …").
      // Тогда берём CDN-имя — иначе файл ляжет без .zip и установщик его не распознает.
      const cdName = pickFilename(u, res.headers)
      if (!rec.fileName) rec.fileName = cdName
      else if (!path.extname(rec.fileName) && path.extname(cdName)) rec.fileName = cdName
      if (!rec.filePath) {
        const base = httpDirOrDefault()
        try { fs.mkdirSync(base, { recursive: true }) } catch {}
        const safe = `${id.replace(/[^a-z0-9]/gi, '_')}_${rec.fileName.replace(/[\\/:*?"<>|]/g, '_')}`
        rec.filePath = path.join(base, safe)
      }
      const len = parseInt(res.headers['content-length'] || '0', 10)
      rec.totalSize = (partial ? offset : 0) + (len || 0)
      rec.downloaded = partial ? offset : 0
      rec.lastBytes = rec.downloaded
      rec.lastTime = Date.now()
      rec.waiting = false

      const out = fs.createWriteStream(rec.filePath, { flags: partial && offset > 0 ? 'a' : 'w' })
      // Продолжать можно только когда файл закрыт: иначе размер на диске ещё неокончательный
      rec.writer = new Promise((resolve) => out.once('close', resolve))
      let interrupted = false
      out.on('error', (err) => {
        interrupted = true
        handle.aborted = true
        req.destroy()
        httpFail(id, err.message)
      })

      res.on('data', (chunk) => {
        rec.downloaded += chunk.length
        rec.retries = 0
        rec.relinks = 0
        const now = Date.now()
        if (now - rec.lastTime >= 700) {
          rec.downloadSpeed = Math.round(((rec.downloaded - rec.lastBytes) * 1000) / (now - rec.lastTime))
          rec.lastBytes = rec.downloaded
          rec.lastTime = now
          rec.eta = rec.downloadSpeed > 0 ? Math.round((rec.totalSize - rec.downloaded) / rec.downloadSpeed) : 0
          broadcastDownloads()
        }
      })
      // Обрыв посреди файла: req.on('error') тут уже не срабатывает, а pipe не закрывает
      // файл сам — без этого загрузка навсегда зависала в статусе «Загрузка»
      res.on('error', () => {})
      res.on('close', () => {
        if (res.complete || interrupted) return
        interrupted = true
        res.unpipe(out)
        out.end()
        if (handle.aborted) return
        rec.writer.then(() => httpRetryLater(id, 'Соединение потеряно'))
      })
      res.pipe(out)
      out.on('finish', () => {
        if (handle.aborted || interrupted) return
        rec.downloadSpeed = 0
        rec.eta = 0
        if (rec.totalSize > 0 && rec.downloaded < rec.totalSize) {
          rec.writer.then(() => httpRetryLater(id, 'Соединение потеряно')) // докачиваем остаток
          return
        }
        // Если имя файла осталось без расширения — определяем архив по магическим
        // байтам (CDN itch отдаёт octet-stream без расширения в URL).
        ensureArchiveExtension(rec)
        rec.status = 'completed'
        rec.waiting = false
        httpHandles.delete(id)
        broadcastDownloads()
      })
    })
    handle.req = req
    req.on('error', (err) => {
      if (handle.aborted) return
      // Нет сети, DNS, таймаут до ответа — соединение вернётся, тогда и продолжим
      if (req.res) return
      httpRetryLater(id, err.message)
    })
    req.on('timeout', () => { req.destroy(new Error('timeout')) })
  }

  make(url, 0)
}

function httpDownloadStart({ url, kind, gameId, gameTitle, filename, refreshFrom, sourceKey }) {
  // Gofile, Mixdrop и другие без открытого API — пользователь качает сам во встроенном окне
  const via = hosts.hostKind(url, kind)
  if (via === 'browser') return openHostBrowser({ url, gameId, gameTitle })
  const resolved = resolveSourceUrl(url, kind)
  if (!resolved) return { error: 'Пустая ссылка' }
  const id = 'http:' + crypto.createHash('md5').update(resolved).digest('hex').slice(0, 16)
  if (httpDownloads.has(id)) return { id, existing: true }
  const rec = {
    id, gameId, gameTitle: gameTitle || resolved, url: resolved, kind: kind || 'direct',
    // Имя файла подсказываем сами: у itch.io прямые ссылки вида /upload2/game/1576684/13619666
    // без расширения, и без подсказки установщик не распознает архив.
    fileName: String(filename || '').replace(/[\\/:*?"<>|]/g, '_'), filePath: '',
    hintName: String(filename || ''), refreshFrom: String(refreshFrom || ''),
    downloaded: 0, totalSize: 0, downloadSpeed: 0, eta: 0,
    status: 'downloading', error: null, addedAt: Date.now(), lastBytes: 0, lastTime: Date.now(),
    // engine: http — обычный HTTP, mega — через API MEGA с расшифровкой
    engine: via === 'mega' ? 'mega' : 'http',
    // MediaFire: ссылка на файл берётся со страницы и устаревает — помним страницу
    pageUrl: via === 'mediafire' ? resolved : '',
    needsResolve: via === 'mediafire',
    // источник в каталоге (url:<ссылка>) — по нему копятся результаты проверок антивирусом
    sourceKey: typeof sourceKey === 'string' ? sourceKey.slice(0, 300) : '',
  }
  httpDownloads.set(id, rec)
  startHttpRequest(id)
  broadcastDownloads()
  return { id }
}

function httpPause(id) {
  const rec = httpDownloads.get(id)
  if (!rec) return
  if (rec.engine === 'browser') {
    try { rec.item?.pause() } catch { /* загрузка уже закончилась */ }
    rec.status = 'paused'
    rec.downloadSpeed = 0
    broadcastDownloads()
    return
  }
  rec.status = 'paused'
  rec.downloadSpeed = 0
  rec.waiting = false
  clearTimeout(rec.retryTimer)
  const h = httpHandles.get(id)
  if (h) { h.aborted = true; if (h.req) h.req.destroy() }
  httpHandles.delete(id)
  broadcastDownloads()
}

function httpResume(id) {
  const rec = httpDownloads.get(id)
  if (!rec) return
  if (rec.engine === 'browser') {
    if (rec.item?.canResume()) {
      rec.item.resume()
      rec.status = 'downloading'
      rec.error = null
    } else {
      httpFail(id, 'Продолжить не получится — удалите загрузку и скачайте заново')
    }
    broadcastDownloads()
    return
  }
  rec.status = 'downloading'
  rec.error = null
  rec.retries = 0
  clearTimeout(rec.retryTimer)
  Promise.resolve(rec.writer).then(() => {
    if (httpDownloads.get(id) === rec && rec.status === 'downloading') startHttpRequest(id)
  })
  broadcastDownloads()
}

// Ответ главного окна на http-link-expired: новая ссылка или пусто, если получить не удалось
function httpRelink(id, url) {
  const rec = httpDownloads.get(id)
  if (!rec || rec.status !== 'downloading') return
  if (!url) {
    httpFail(id, 'Ссылка на файл устарела. Удалите загрузку и начните заново')
    return
  }
  rec.url = String(url)
  startHttpRequest(id)
}

function httpRemove(id, deleteFiles) {
  const rec = httpDownloads.get(id)
  if (!rec) return
  if (rec.engine === 'browser' && rec.item && rec.item.getState() === 'progressing') {
    try { rec.item.cancel() } catch { /* уже отменена */ }
  }
  clearTimeout(rec.retryTimer)
  const h = httpHandles.get(id)
  if (h) { h.aborted = true; if (h.req) h.req.destroy() }
  httpHandles.delete(id)
  httpDownloads.delete(id)
  if (deleteFiles !== false && rec.filePath) fs.promises.rm(rec.filePath, { force: true }).catch(() => {})
  broadcastDownloads()
}

// --- MEGA: файл качается через API и расшифровывается на лету (megajs) ---

function megaError(err) {
  const msg = String(err?.message || err || '')
  if (/EOVERQUOTA|quota|bandwidth|509/i.test(msg)) return 'MEGA: исчерпан бесплатный лимит трафика. Попробуйте позже или скачайте через сайт MEGA'
  if (/ENOENT|-9\b|not found/i.test(msg)) return 'Файл на MEGA удалён или ссылка неверная'
  if (/key|decrypt|-14\b/i.test(msg)) return 'В ссылке MEGA нет ключа (часть после #) или он неверный'
  return `MEGA: ${msg || 'ошибка загрузки'}`
}

function httpTargetPath(id, fileName) {
  const base = httpDirOrDefault()
  try { fs.mkdirSync(base, { recursive: true }) } catch {}
  return path.join(base, `${id.replace(/[^a-z0-9]/gi, '_')}_${String(fileName).replace(/[\\/:*?"<>|]/g, '_')}`)
}

function trackProgress(rec) {
  const now = Date.now()
  if (now - rec.lastTime < 700) return
  rec.downloadSpeed = Math.round(((rec.downloaded - rec.lastBytes) * 1000) / (now - rec.lastTime))
  rec.lastBytes = rec.downloaded
  rec.lastTime = now
  rec.eta = rec.downloadSpeed > 0 ? Math.round((rec.totalSize - rec.downloaded) / rec.downloadSpeed) : 0
  broadcastDownloads()
}

async function startMegaRequest(id) {
  const rec = httpDownloads.get(id)
  if (!rec || httpHandles.has(id)) return
  const handle = { req: { destroy() {} }, aborted: false }
  httpHandles.set(id, handle)
  rec.status = 'downloading'
  rec.error = null
  rec.waiting = true
  broadcastDownloads()

  let file
  try {
    file = MegaFile.fromURL(rec.url)
    await file.loadAttributes()
    if (file.directory) {
      const files = (file.children || []).filter((f) => !f.directory)
      if (files.length !== 1) throw new Error('ссылка ведёт на папку с несколькими файлами — нужна ссылка на сам файл')
      file = files[0]
    }
  } catch (err) {
    httpHandles.delete(id)
    if (handle.aborted) return
    if (!net.isOnline()) return httpRetryLater(id, 'Нет сети')
    return httpFail(id, megaError(err))
  }
  if (handle.aborted) return

  if (!rec.fileName) rec.fileName = file.name || 'download.bin'
  if (!rec.filePath) rec.filePath = httpTargetPath(id, rec.fileName)
  let offset = httpFileSize(rec)
  if (offset > file.size) offset = 0
  rec.totalSize = file.size
  rec.downloaded = offset
  rec.lastBytes = offset
  rec.lastTime = Date.now()
  rec.waiting = false

  const stream = file.download({ start: offset, maxConnections: 4 })
  handle.req = { destroy: () => stream.destroy() }
  const out = fs.createWriteStream(rec.filePath, { flags: offset > 0 ? 'a' : 'w' })
  rec.writer = new Promise((resolve) => out.once('close', resolve))
  let failed = false
  out.on('error', (err) => {
    failed = true
    handle.aborted = true
    stream.destroy()
    httpFail(id, err.message)
  })
  stream.on('data', (chunk) => {
    rec.downloaded += chunk.length
    rec.retries = 0
    trackProgress(rec)
  })
  stream.on('error', (err) => {
    if (handle.aborted || failed) return
    failed = true
    stream.unpipe(out)
    out.end()
    httpHandles.delete(id)
    const message = megaError(err)
    rec.writer.then(() => (/лимит|удалён|ключа/.test(message) ? httpFail(id, message) : httpRetryLater(id, message)))
  })
  stream.pipe(out)
  out.on('finish', () => {
    if (handle.aborted || failed) return
    rec.downloadSpeed = 0
    rec.eta = 0
    httpHandles.delete(id)
    if (rec.downloaded < rec.totalSize) {
      rec.writer.then(() => httpRetryLater(id, 'Соединение потеряно'))
      return
    }
    ensureArchiveExtension(rec)
    rec.status = 'completed'
    rec.waiting = false
    broadcastDownloads()
  })
}

// --- Встроенное окно для сервисов без открытого API (Gofile, Mixdrop и др.) ---
// Пользователь сам нажимает «Скачать» на странице сервиса (капчи, ожидание — как в браузере),
// а лаунчер перехватывает файл и дальше ставит игру как обычную загрузку.
// Окно без preload и в отдельной сессии: у страниц сервиса нет доступа к лаунчеру.

const FILEHOST_PARTITION = 'persist:lustre-filehosts'

function baseDomain(host) {
  return String(host || '').split('.').slice(-2).join('.')
}

function openHostBrowser({ url, gameId, gameTitle }) {
  if (!/^https?:\/\//i.test(String(url || ''))) return { error: 'Некорректная ссылка' }
  const site = baseDomain(hosts.hostOf(url))
  const label = hosts.hostLabel(url)
  const win = new BrowserWindow({
    width: 1180, height: 820, minWidth: 720, minHeight: 520,
    title: `Скачивание «${gameTitle || 'игры'}» с ${label}`,
    autoHideMenuBar: true, backgroundColor: '#ffffff', icon: APP_ICON,
    webPreferences: { partition: FILEHOST_PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false },
  })
  win.setMenu(null)
  externalContents.add(win.webContents)
  // рекламные всплывающие окна не открываем; переход внутри того же сервиса — в этом окне
  win.webContents.setWindowOpenHandler(({ url: next }) => {
    if (baseDomain(hosts.hostOf(next)) === site) win.loadURL(next)
    return { action: 'deny' }
  })
  win.webContents.on('page-title-updated', (e) => e.preventDefault())

  const ses = session.fromPartition(FILEHOST_PARTITION)
  let captured = false
  const onWillDownload = (_e, item, contents) => {
    if (contents !== win.webContents || captured) return
    captured = true
    const id = 'http:' + crypto.createHash('md5').update(`${item.getURL()}|${Date.now()}`).digest('hex').slice(0, 16)
    const fileName = item.getFilename() || 'download.bin'
    const rec = {
      id, gameId, gameTitle: gameTitle || fileName, url: item.getURL(), kind: 'browser', engine: 'browser',
      fileName, filePath: httpTargetPath(id, fileName), hintName: fileName, refreshFrom: '',
      downloaded: 0, totalSize: item.getTotalBytes(), downloadSpeed: 0, eta: 0,
      status: 'downloading', error: null, addedAt: Date.now(), lastBytes: 0, lastTime: Date.now(), item,
    }
    item.setSavePath(rec.filePath)
    item.on('updated', (_ev, state) => {
      rec.totalSize = item.getTotalBytes()
      rec.downloaded = item.getReceivedBytes()
      rec.waiting = state === 'interrupted'
      if (state === 'interrupted') rec.downloadSpeed = 0
      trackProgress(rec)
    })
    item.once('done', (_ev, state) => {
      rec.item = null
      if (!win.isDestroyed()) win.destroy()
      if (!httpDownloads.has(id)) return // загрузку удалили
      if (state === 'completed') {
        rec.downloaded = rec.totalSize = item.getReceivedBytes()
        ensureArchiveExtension(rec)
        rec.status = 'completed'
        rec.waiting = false
        rec.downloadSpeed = 0
        broadcastDownloads()
      } else {
        httpFail(id, state === 'cancelled' ? 'Загрузка отменена' : 'Загрузка прервалась — скачайте заново')
      }
    })
    httpDownloads.set(id, rec)
    broadcastDownloads()
    // окно больше не нужно; скрываем, а не закрываем, пока файл качается
    win.hide()
    if (mainWindow && !mainWindow.isDestroyed()) { mainWindow.show(); mainWindow.focus() }
  }
  ses.on('will-download', onWillDownload)
  win.on('closed', () => ses.removeListener('will-download', onWillDownload))
  win.loadURL(url, { userAgent: hosts.BROWSER_UA })
  return { browser: true, host: label }
}

// --- GAME INSTALLATION ---
import installerModule from './installer.cjs'
import playtime from './process-watcher.cjs'
import gameExitLog from './gameExitLog.cjs'
import gameCrash from './gameCrash.cjs'
import repackExtras from './repackExtras.cjs'
import missingDlls from './missingDlls.cjs'
import gogSavePaths from './gogSavePaths.cjs'
import torrentInPlace from './torrentInPlace.cjs'
import translator from './translator/index.cjs'
const {
  detectInstall, extractArchive, hoistGameRoot, findInstallerIn, isProtectedPath, isInside, samePath,
  freeSpace, pathSize, sameVolume, formatSize, rankGameExecutable, findGameRootFromExe,
  sanitizeName, uniqueDest, moveFolder, getGamesDir, loadRegistry, registerGame,
  removeGameEntry, launchInstalledGame, launchInstaller, waitProcessExit, unblockFolder,
  extractNestedArchives, detectInstallerType, runInstallerSilently, ISO_FILE_RE, mountIso, dismountIso,
  createDesktopShortcut, loadAppPaths, saveAppPaths, getBundled7z,
  folderOnDrive, migrateCustomPaths, rememberOldGamesDir, legacyDirs, wizardDirArgs, gameNameVariants, defaultWizardDirs,
} = installerModule

// Папки загрузок: их саму целиком лаунчер не удаляет никогда
const protectedDownloadDirs = () => [
  QB_SAVE_PATH, LEGACY_QB_SAVE_PATH, HTTP_DIR, downloadDirOrDefault(), httpDirOrDefault(), getGamesDir(),
  ...legacyDirs('legacyDownloadDirs'), ...legacyDirs('legacyInstallDirs'),
]

// Удаляет то, что лаунчер сам скачал или распаковал; защищённые папки пропускает
async function removeLauncherFiles(target) {
  if (!target || isProtectedPath(target, protectedDownloadDirs())) return false
  await fs.promises.rm(target, { recursive: true, force: true }).catch(() => {})
  return true
}

// Образы дисков, подключённые для установки: id загрузки → путь к .iso.
// Отключаются, когда установочные файлы больше не нужны (dropDownload).
const mountedIsos = new Map()

async function releaseMountedIso(gameId) {
  const iso = mountedIsos.get(gameId)
  if (!iso) return
  mountedIsos.delete(gameId)
  await dismountIso(iso)
}

// Убирает загрузку после установки: торрент вместе с файлами или запись прямой загрузки
async function dropDownload(gameId, contentPath) {
  await releaseMountedIso(gameId)
  if (!httpDownloads.has(gameId)) qbRequest('/api/v2/torrents/delete', 'POST', { hashes: gameId, deleteFiles: 'true' }).catch(() => {})
  httpDownloads.delete(gameId)
  return removeLauncherFiles(contentPath)
}

// Раздача без корневой папки: content_path совпадает с папкой загрузок, и в ней лежат чужие файлы.
// Переносим файлы этой раздачи в отдельную папку, чтобы установка не задела остальное.
async function stageRootlessTorrent(t) {
  const files = await qbRequest(`/api/v2/torrents/files?hash=${t.hash}`)
  if (!Array.isArray(files) || files.length === 0) return null
  const staging = uniqueDest(path.join(t.save_path, `.lustre-install-${t.hash.slice(0, 8)}`))
  for (const f of files) {
    const src = path.join(t.save_path, f.name)
    const dst = path.join(staging, f.name)
    await fs.promises.mkdir(path.dirname(dst), { recursive: true })
    await fs.promises.rename(src, dst).catch(async () => {
      await fs.promises.cp(src, dst)
      await fs.promises.rm(src, { force: true }).catch(() => {})
    })
  }
  return staging
}

// Хватит ли места: распаковка требует как минимум объёма архива, перенос на другой диск — объёма папки
async function checkFreeSpace(source, targetDir, factor) {
  const need = Math.round((await pathSize(source)) * factor)
  const free = freeSpace(targetDir)
  if (free === null || need === 0 || free >= need) return null
  return `Недостаточно места на диске ${path.parse(path.resolve(targetDir)).root}: нужно примерно ${formatSize(need)}, свободно ${formatSize(free)}. Освободите место или выберите другую папку установки в Настройках → Хранилище.`
}

const installingIds = new Set()
// Идущие установки: последнее состояние каждой. Страницы загрузок и игры спрашивают его при
// открытии (install-status) — раньше после перехода между страницами состояние терялось,
// и кнопка «Установить» снова становилась доступной, хотя установщик ещё работал.
const installStatus = new Map()

function sendInstallProgress(payload) {
  const id = payload?.gameId
  if (id) {
    const merged = { ...(installStatus.get(id) || {}), ...payload }
    if (payload.phase === 'idle' || payload.phase === 'done') installStatus.delete(id)
    else installStatus.set(id, merged)
    payload = merged // catalogId из ранних событий доходит и до поздних
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('install-progress', payload)
  }
}

ipcMain.handle('install-status', () => [...installStatus.values()])

// Установка игры. Вынесена в отдельную функцию, чтобы обёртка могла
// отслеживать занятость лаунчера (нельзя предлагать перезапуск под обновление,
// пока идёт установка).
async function installGameImpl(gameId, opts = {}) {
  let contentPath
  // источник для отчёта о проверке: хеш раздачи или ссылка из каталога
  let sourceKey = ''
  let baseNameHint
  // id игры в каталоге Lustre — нужен, чтобы засчитывать наигранное время:
  // в реестре installed хранится id скачивания, поэтому catalogId сохраняем отдельно.
  let catalogId = 0

  const hd = httpDownloads.get(gameId)
  if (hd) {
    // Прямая загрузка (Direct / Pixeldrain)
    if (hd.status !== 'completed') return { error: 'Загрузка ещё не завершена' }
    contentPath = hd.filePath
    baseNameHint = hd.gameTitle
    catalogId = Number(hd.gameId) || 0
    sourceKey = hd.sourceKey || ''
    if (!contentPath || !fs.existsSync(contentPath)) return { error: 'Файл загрузки не найден' }
  } else {
    let torrents
    try { torrents = await qbRequest('/api/v2/torrents/info') } catch { return { error: 'qBittorrent недоступен' } }
    const t = Array.isArray(torrents) ? torrents.find(x => x.hash === gameId) : null
    if (!t) return { error: 'Загрузка не найдена' }
    if (t.progress < 1) return { error: 'Загрузка ещё не завершена' }

    // Обновление поверх установленной игры: файлы уже на месте, переносить и проверять нечего
    if (torrentInPlace.getRecord(t.hash)) {
      const tagId = Number(/lustre-game-(\d+)/.exec(String(t.tags || ''))?.[1]) || 0
      const done = await torrentInPlace.finishInPlace(t.hash, tagId)
      if (done) return done
    }

    // Приостанавливаем сидирование, чтобы qb отпустил файлы (иначе EPERM при переносе)
    await qbPauseTorrent(gameId).catch(() => {})
    await new Promise(r => setTimeout(r, 800))

    contentPath = t.content_path
    if (contentPath && t.save_path && samePath(contentPath, t.save_path)) {
      contentPath = await stageRootlessTorrent(t).catch(() => null)
      if (!contentPath) return { error: 'Не удалось отделить файлы раздачи от остальных загрузок' }
    }
    baseNameHint = t.name
    // каталожный id добавляется тегом при загрузке (см. torrent-add)
    const tagMatch = /lustre-game-(\d+)/.exec(String(t.tags || ''))
    if (tagMatch) catalogId = Number(tagMatch[1]) || 0
    if (/^[0-9a-f]{40}$/i.test(t.hash || '')) sourceKey = `btih:${t.hash.toLowerCase()}`
    if (!contentPath || !fs.existsSync(contentPath)) return { error: 'Файлы загрузки не найдены: ' + (contentPath || '?') }
  }

  // Проверка Защитником Windows до распаковки. Итог (без самих файлов) уходит в каталог,
  // чтобы другие игроки видели его до скачивания. Найдена угроза — установка останавливается,
  // а продолжить игрок может сам (opts.skipScan).
  // установка началась: запоминаем, к какой игре каталога она относится
  installStatus.set(gameId, { ...(installStatus.get(gameId) || {}), gameId, catalogId, phase: 'install', percent: -1 })

  if (!opts.skipScan) {
    sendInstallProgress({ gameId, catalogId, phase: 'scan', percent: -1 })
    // Журнал защиты: что постоянная защита Windows уже удалила или убрала в карантин, пока шла
    // загрузка. Проверка scanPath таких файлов не видит — их нет на диске. Берём записи с момента
    // появления папки раздачи (с запасом), чтобы не показывать находки прошлых загрузок.
    let since = 0
    try { since = fs.statSync(contentPath).birthtimeMs - 10 * 60 * 1000 } catch { /* нет даты — все записи */ }
    const [scan, sha256, journal] = await Promise.all([
      defender.scanPath(contentPath),
      defender.sha256File(contentPath),
      defender.journal(contentPath, { since }).catch(() => []),
    ])
    // «Разрешено» — игрок сам разрешил файл в Защитнике раньше: это не повод останавливать установку
    const removed = journal.filter((j) => j.action !== 'allowed')
    const threats = [...new Set([...scan.threats, ...removed.map((j) => j.threat).filter(Boolean)])]
    const verdict = scan.status === 'threat' || removed.length ? 'threat' : scan.status
    if ((verdict === 'clean' || verdict === 'threat') && catalogId > 0 && sourceKey) {
      try {
        mainWindow?.webContents.send('scan-result', {
          gameId: catalogId, sourceKey, sha256, verdict, threats,
          // файлы из журнала — без SHA-256: их уже нет на диске
          files: [...(scan.files || []), ...removed.map((j) => ({ threat: j.threat, path: j.file.replace(/\\/g, '/'), sha256: '' }))].slice(0, 20),
          engine: scan.engine || 'Windows Defender',
        })
      } catch { /* окно закрыто */ }
    }
    if (verdict === 'threat') {
      sendInstallProgress({ gameId, catalogId, phase: 'idle', percent: -1 })
      const names = threats.length ? threats.join(', ') : 'угроза'
      const what = removed.length ? ` (уже удалено или в карантине: ${removed.length})` : ''
      return {
        error: `Защитник Windows нашёл: ${names}${what}. Установка остановлена.`,
        threat: true, threats, sourceKey,
        // что Защитник уже сделал с файлами раздачи — по журналу защиты
        journal: removed.slice(0, 20),
      }
    }
  }

  // Снимаем метку блокировки Windows (Mark of the Web) со всех файлов
  await unblockFolder(contentPath)

  const det = detectInstall(contentPath)
  if (!det) return { error: 'Не удалось определить содержимое загрузки' }

  const baseName = sanitizeName(baseNameHint || gameId)
  const gamesDir = getGamesDir()

  // Финализация: находим exe (ранжирование как в Hydra), корень игры — на верхний уровень, регистрируем
  const finalizeInstall = async (dest, kind) => {
    let exePath = rankGameExecutable(dest, baseName)
    // скрипт-запускалка (Launcher\Start.bat) ссылается на соседние папки сборки по относительным
    // путям («..\Game») — структуру такой сборки не меняем
    if (exePath && !installerModule.isLaunchScript(exePath)) {
      const root = findGameRootFromExe(exePath)
      if (root && hoistGameRoot(dest, root)) exePath = rankGameExecutable(dest, baseName)
    }
    // Распакованная игра намного меньше скачанного — значит, распаковали не то (например, кряк
    // рядом с готовой игрой). Скачанные файлы тогда не удаляем: их можно установить заново.
    let keepDownload = false
    // кряк отдельно в раздаче (папка Crack\ рядом с игрой) — ставим; несколько — спросим игрока
    const crack = exePath ? await resolveCrack(dest, [dest, contentPath]) : null
    if (crack?.status === 'choose') keepDownload = true
    if (kind === 'archive') {
      const [installedBytes, downloadedBytes] = await Promise.all([pathSize(dest), pathSize(contentPath)])
      keepDownload = keepDownload || (downloadedBytes > 0 && installedBytes < downloadedBytes * 0.5)
      if (keepDownload) console.warn(`[Install] распаковано ${installedBytes} из ${downloadedBytes} байт — загрузку не удаляю`)
    }
    // DLC, «Addition», бонусы, отдельные установщики: лаунчер их не ставит — сообщаем игроку, а раздачу,
    // в которой они лежат, не удаляем (раньше она стиралась вместе с ними)
    let extras = null
    try { extras = repackExtras.findRepackExtras({ dest, contentPath, mainInstaller: findInstallerIn(contentPath) }) } catch { /* не критично */ }
    if (extras?.distribution && !keepDownload) {
      keepDownload = true
      console.log('[Install] в раздаче есть дополнения — загрузку не удаляю:', extras.items.map((i) => i.name).join(', '))
    }
    const entry = {
      id: gameId,
      catalogId,
      name: baseName,
      installPath: dest,
      // папку создал лаунчер: при удалении игры её можно стереть целиком
      managed: true,
      exePath,
      kind,
      installedAt: Date.now(),
      playtimeMs: 0,
      ...(keepDownload ? { sourcePath: contentPath } : {}),
      ...crackFields(crack),
      // пути — в реестре: открыть файл или инструкцию рендерер может только по номеру из этого списка
      ...(extras?.items.length ? { extras: {
        items: extras.items.map((i) => i.name),
        files: extras.items.map(({ name, path: p, type }) => ({ name, path: p, type })),
        instructions: extras.instructions.map(({ name, path: p }) => ({ name, path: p })),
        extrasDir: extras.extrasDir,
        distribution: extras.distribution,
      } } : {}),
    }
    registerGame(entry)
    // catalogId — id игры в каталоге (для статистики установок), gameId — id скачивания
    sendInstallProgress({ gameId, catalogId, phase: 'done', percent: 100 })
    if (entry.extras) {
      try {
        mainWindow?.webContents.send('install-extras', extrasNotice(entry))
      } catch { /* окно закрыто */ }
    }
    // Убираем торрент/запись загрузки и временные файлы
    if (!keepDownload) await dropDownload(gameId, contentPath)
    return { ...entry, keptDownload: keepDownload }
  }

  // Тихая установка: известный тип установщика ставим без мастера прямо в папку игр лаунчера,
  // поэтому exe находится сам. Возвращает null, если нужно перейти к обычной установке с мастером.
  const installSilently = async (installerPath, sourcePath) => {
    const type = detectInstallerType(installerPath)
    if (!type) return null
    let source = sourcePath
    let installer = installerPath
    // Установщик распакован в папку игр под именем игры: освобождаем это имя для самой игры
    if (samePath(path.dirname(source), gamesDir) && isInside(installer, source)) {
      const moved = uniqueDest(path.join(gamesDir, `.setup-${baseName}`))
      try {
        await fs.promises.rename(source, moved)
        installer = path.join(moved, path.relative(source, installer))
        source = moved
      } catch { /* папка занята: поставим игру рядом под другим именем */ }
    }
    // Установщики репаков распаковывают сжатые данные: места нужно заметно больше их размера
    const noSpace = await checkFreeSpace(source, gamesDir, 2)
    if (noSpace) return { error: noSpace }
    const target = uniqueDest(path.join(gamesDir, baseName))

    // awaitingAdmin: установщик ждёт подтверждения прав администратора (UAC) — с телефона его не
    // подтвердить, телефон показывает «нужен человек за ПК»; снимается, когда установщик запустился
    const needsAdmin = installerModule.installerNeedsAdmin(installer, type)
    sendInstallProgress({ gameId, phase: 'install', percent: -1, silent: true, awaitingAdmin: needsAdmin })
    // Прогресса установщик не сообщает: показываем, сколько уже записано в папку игры
    const sizeTimer = setInterval(async () => {
      const bytes = await pathSize(target)
      sendInstallProgress({ gameId, phase: 'install', percent: -1, silent: true, bytes })
    }, 3000)
    let res
    try {
      res = await runInstallerSilently(installer, type, target, () => {
        if (needsAdmin) sendInstallProgress({ gameId, phase: 'install', percent: -1, silent: true, awaitingAdmin: false })
      })
    } finally {
      clearInterval(sizeTimer)
    }
    if (res.cancelled) {
      sendInstallProgress({ gameId, phase: 'idle', percent: -1 })
      return { error: 'Установка отменена: установщику нужны права администратора' }
    }
    if (!res.ok) {
      console.warn('[Install] тихая установка не удалась, переходим к мастеру:', res.error || `код ${res.code}`)
      if (isInside(target, gamesDir)) await fs.promises.rm(target, { recursive: true, force: true }).catch(() => {})
      return { fallback: installer, source }
    }

    const exePath = rankGameExecutable(target, baseName)
    // Мастер репака мог предлагать «Crack version / Steam version»: без мастера ставится вариант
    // по умолчанию, и иногда это версия для Steam — игра откроет магазин Steam. Проверяем и,
    // если кряка нет, оставляем установщик: игрок переустановит с мастером без нового скачивания.
    // Кряк лежит в раздаче отдельно (папка RUNE\, FLT\, Crack\…) — ставим сами; несколько — спросим.
    const crack = exePath ? await resolveCrack(target, [source, contentPath]) : null
    const crackMissing = crack?.status === 'steam-only'
    const crackOptions = crack?.status === 'choose' ? crack.options : null
    if (crackMissing) console.warn('[Install] после тихой установки нет кряка (оригинальный Steam API):', baseName)
    const keepSetup = !exePath || crackMissing || !!crackOptions
    registerGame({
      id: gameId, catalogId, name: baseName, installPath: target,
      // папку указал лаунчер: при удалении игры её можно стереть целиком
      managed: true,
      exePath, kind: 'installer', silent: true,
      // пока exe не найден или кряк не применён, установочные файлы держим: для переустановки
      ...(keepSetup ? { sourcePath: source, setupPath: installer } : {}),
      ...crackFields(crack),
      installedAt: Date.now(), playtimeMs: 0,
    })
    if (!keepSetup) await dropDownload(gameId, source)
    sendInstallProgress({ gameId, phase: exePath ? 'done' : 'idle', percent: exePath ? 100 : -1 })
    return exePath
      ? { ok: true, kind: 'installer', installPath: target, exePath, ...crackFields(crack) }
      : { ok: true, kind: 'installer', installPath: target, message: `Игра установлена в «${target}», но файл запуска не найден. Укажите exe на странице игры.` }
  }

  // Установщик: запускаем и ждём, пока пользователь укажет exe. Файлы загрузки не трогаем до этого:
  // установщики Inno Setup (почти все репаки) сразу передают работу своей копии во временной папке,
  // и раньше лаунчер стирал файлы, пока установка ещё читала их.
  const runInstallerFrom = async (installerPathIn, sourcePathIn) => {
    let installerPath = installerPathIn
    let sourcePath = sourcePathIn
    if (loadAppPaths().autoInstallSetups !== false) {
      const silent = await installSilently(installerPath, sourcePath)
      if (silent && !silent.fallback) return silent
      // не получилось без мастера — запускаем как обычно
      if (silent?.fallback) { installerPath = silent.fallback; sourcePath = silent.source }
    }
    // Мастеру подставляем папку игр лаунчера: там лаунчер сам найдёт игру после установки
    const expectedDir = uniqueDest(path.join(gamesDir, baseName))
    const { launchRes, noDir } = await startWizard(gameId, installerPath, expectedDir)
    if (launchRes?.error) return { error: 'Не удалось запустить установщик: ' + launchRes.error }
    registerGame({
      id: gameId, catalogId, name: baseName, installPath: '', exePath: null, kind: 'installer',
      sourcePath, expectedDir, ...(noDir ? { wizardNoDir: true } : {}), installedAt: Date.now(), playtimeMs: 0,
    })
    followWizard(gameId, catalogId, launchRes.pid)
    return {
      ok: true, kind: 'installer', wizard: true, suggestedDir: expectedDir, noDir,
      message: 'Установщик запущен — установите игру и укажите exe на странице игры',
    }
  }

  // Образ диска подключается виртуальным диском: когда 7-Zip не смог его распаковать или
  // установщик не справился с распакованной копией (старые игры требуют «настоящий» диск).
  // Пока идёт установка мастером, образ остаётся подключённым — его отключит dropDownload,
  // когда пользователь укажет exe или удалит игру.
  const installFromIso = async (isoPath) => {
    sendInstallProgress({ gameId, phase: 'install', percent: -1 })
    let drive
    try {
      drive = await mountIso(isoPath)
    } catch (err) {
      sendInstallProgress({ gameId, phase: 'idle', percent: -1 })
      return { error: 'Не удалось подключить образ диска: ' + (err.message || err) }
    }
    mountedIsos.set(gameId, isoPath)

    const installer = findInstallerIn(drive)
    if (installer) {
      // установочные файлы — сама загрузка (образ): её уберёт dropDownload после установки
      const res = await runInstallerFrom(installer, contentPath)
      if (!res?.wizard) await releaseMountedIso(gameId)
      return res
    }

    // Установщика нет, но на диске готовая игра — копируем её в папку игр
    if (rankGameExecutable(drive, baseName)) {
      const noSpace = await checkFreeSpace(isoPath, gamesDir, 1)
      if (noSpace) { await releaseMountedIso(gameId); return { error: noSpace } }
      const target = uniqueDest(path.join(gamesDir, baseName))
      try {
        await fs.promises.cp(drive, target, { recursive: true })
      } catch (err) {
        await releaseMountedIso(gameId)
        await fs.promises.rm(target, { recursive: true, force: true }).catch(() => {})
        return { error: 'Не удалось скопировать игру с образа: ' + (err.message || err) }
      }
      await releaseMountedIso(gameId)
      await unblockFolder(target)
      const entry = await finalizeInstall(target, 'archive')
      return { ok: true, kind: 'archive', installPath: target, exePath: entry.exePath }
    }

    await releaseMountedIso(gameId)
    sendInstallProgress({ gameId, phase: 'idle', percent: -1 })
    return { error: 'В образе диска не найдены ни установщик, ни файл игры' }
  }

  let dest

  if (det.kind === 'installer') return runInstallerFrom(det.installerPath, contentPath)

  // Архивы — создаём папку игры и распаковываем туда (с перебором паролей репаков)
  if (det.kind === 'archive') {
    const noSpace = await checkFreeSpace(det.archivePath, gamesDir, 1)
    if (noSpace) return { error: noSpace }
    dest = uniqueDest(path.join(gamesDir, baseName))
    sendInstallProgress({ gameId, phase: 'install', percent: 0 })
    const isIso = ISO_FILE_RE.test(det.archivePath)
    try {
      await extractArchive(det.archivePath, dest, (pct) => sendInstallProgress({ gameId, phase: 'install', percent: pct }))
    } catch (err) {
      // не оставляем полураспакованную папку
      await fs.promises.rm(dest, { recursive: true, force: true }).catch(() => {})
      if (isIso) {
        console.warn('[Install] образ не распаковался, подключаю его:', err.message || err)
        return installFromIso(det.archivePath)
      }
      return { error: 'Ошибка распаковки: ' + (err.message || err) }
    }
    sendInstallProgress({ gameId, phase: 'install', percent: -1 })
    // Внутри был ещё архив (или несколько слоёв): распаковываем, пока не появится игра
    try {
      await extractNestedArchives(dest, baseName, {
        onProgress: (pct) => sendInstallProgress({ gameId, phase: 'install', percent: pct }),
        beforeExtract: async (inner) => {
          const noSpace = await checkFreeSpace(inner.first.path, dest, 1)
          if (noSpace) throw new Error(noSpace)
          sendInstallProgress({ gameId, phase: 'install', percent: 0 })
        },
      })
    } catch (err) {
      await fs.promises.rm(dest, { recursive: true, force: true }).catch(() => {})
      return { error: 'Ошибка распаковки вложенного архива: ' + (err.message || err) }
    }
    sendInstallProgress({ gameId, phase: 'install', percent: -1 })
    // В архиве оказался установщик, а не готовая игра: запускаем его из распакованной папки
    if (!rankGameExecutable(dest, baseName)) {
      const installer = findInstallerIn(dest)
      if (installer && isIso) {
        // образ пока не удаляем: он понадобится, если тихая установка не получится
        const silent = loadAppPaths().autoInstallSetups !== false ? await installSilently(installer, dest) : null
        if (silent && !silent.fallback) {
          if (silent.ok) await dropDownload(gameId, contentPath)
          return silent
        }
        await fs.promises.rm(silent?.source || dest, { recursive: true, force: true }).catch(() => {})
        return installFromIso(det.archivePath)
      }
      if (installer) {
        await dropDownload(gameId, contentPath)
        return runInstallerFrom(installer, dest)
      }
      // в образе нет ни игры, ни установщика (например, нестандартная структура) — подключаем
      if (isIso) {
        await fs.promises.rm(dest, { recursive: true, force: true }).catch(() => {})
        return installFromIso(det.archivePath)
      }
    }
    const entry = await finalizeInstall(dest, 'archive')
    return {
      ok: true, kind: 'archive', installPath: dest, exePath: entry.exePath,
      ...(entry.keptDownload ? { message: `Распакованная игра намного меньше скачанных файлов — возможно, установка неполная. Скачанные файлы сохранены: ${contentPath}` } : {}),
    }
  }

  // Готовая папка с игрой (или одиночный файл-торрент) — в папку установленных игр
  if (!sameVolume(contentPath, gamesDir)) {
    const noSpace = await checkFreeSpace(contentPath, gamesDir, 1)
    if (noSpace) return { error: noSpace }
  }
  sendInstallProgress({ gameId, phase: 'install', percent: -1 })
  if (det.singleFile) {
    // одиночный exe: создаём папку с именем торрента и переносим только сам файл
    dest = uniqueDest(path.join(gamesDir, baseName))
    await fs.promises.mkdir(dest, { recursive: true })
    const target = path.join(dest, path.basename(det.singleFile))
    try {
      await fs.promises.rename(det.singleFile, target)
    } catch {
      await fs.promises.cp(det.singleFile, target)
      await fs.promises.rm(det.singleFile, { force: true }).catch(() => {})
    }
  } else {
    dest = await moveFolder(det.gameFolder, gamesDir, baseName)
  }
  const entry = await finalizeInstall(dest, 'portable')
  return { ok: true, kind: 'portable', installPath: dest, exePath: entry.exePath }
}

// Установки по одной: распаковщики репаков (CLS-srep, 7-Zip, unarc) занимают по 2–4 ГБ памяти,
// и две установки сразу могли съесть всю оперативную память. Следующая ждёт окончания текущей.
let installQueue = Promise.resolve()

ipcMain.handle('install-game', async (e, gameId, opts) => {
  // Повторный клик, пока идёт установка, запускал вторую параллельную
  if (installingIds.has(gameId)) return { error: 'Игра уже устанавливается' }
  installingIds.add(gameId)
  activeInstalls++
  // название из каталога (прямая загрузка или запомненное для торрента) — до установки:
  // после неё запись загрузки удаляется
  const catalogTitle = httpDownloads.get(gameId)?.gameTitle || loadDownloadTitles()[String(gameId).toLowerCase()] || ''
  const waitFor = installQueue
  let release = () => {}
  installQueue = new Promise((r) => { release = r })
  try {
    if (activeInstalls > 1) sendInstallProgress({ gameId, phase: 'install', percent: -1, queued: true })
    await waitFor
    // очередь дошла: снимаем пометку «в очереди» — иначе она оставалась в состоянии установки
    // (sendInstallProgress сливает события) и карточка до конца писала «ждёт другую установку»
    if (installStatus.get(gameId)?.queued) sendInstallProgress({ gameId, phase: 'install', percent: -1, queued: false })
    await pauseSeedingForInstall()
    let res
    try {
      res = await installGameImpl(gameId, { skipScan: opts?.skipScan === true })
    } finally {
      await resumeSeedingAfterInstall()
    }
    if (catalogTitle) {
      const entry = loadRegistry().find((g) => g.id === gameId)
      if (entry && entry.title !== catalogTitle) registerGame({ ...entry, title: catalogTitle })
    }
    return res
  } catch (err) {
    console.error('[Install]', err)
    return { error: 'Установка прервалась: ' + (err?.message || err) }
  } finally {
    installingIds.delete(gameId)
    // установка с мастером (phase 'installer') продолжается вне лаунчера — её состояние оставляем
    if (installStatus.get(gameId)?.phase !== 'installer') installStatus.delete(gameId)
    activeInstalls--
    release() // следующая установка из очереди
    maybeInstallUpdate() // установка закончилась — можно ставить обновление
  }
})

// Уведомления лаунчера. По умолчанию — свои всплывашки в правом нижнем углу экрана (как в Steam);
// в настройках можно вернуть системные уведомления Windows.
// Клик по уведомлению — фокус главного окна + событие в рендерер (navigate и т.п.)
const TOAST_KINDS = new Set(['notify', 'message', 'group', 'friend', 'game', 'call', 'achievement'])
ipcMain.handle('notify-show', (e, opts) => {
  try {
    const title = String(opts?.title || 'Lustre').slice(0, 120)
    const body = String(opts?.body || '').slice(0, 500)
    const kind = TOAST_KINDS.has(opts?.kind) ? opts.kind : 'notify'
    const avatar = typeof opts?.icon === 'string' && /^(https?:|data:image\/)/i.test(opts.icon) ? opts.icon.slice(0, 2048) : ''
    const toast = { kind, title, body, icon: avatar, payload: opts?.payload ?? null }
    if (opts?.style !== 'windows') return showLauncherToast(toast)
    // Во время игры — уведомление в оверлее (системные тосты Windows глушит в полноэкранных играх)
    if (showGameToast(toast)) return true
    if (!Notification.isSupported()) return false
    let icon
    try {
      icon = nativeImage.createFromPath(APP_ICON)
      if (icon.isEmpty()) icon = undefined
    } catch { icon = undefined }
    const n = new Notification({ title, body, icon, silent: !!opts?.silent })
    n.on('click', () => {
      try {
        if (mainWindow && !mainWindow.isDestroyed()) {
          if (mainWindow.isMinimized()) mainWindow.restore()
          mainWindow.show()
          mainWindow.focus()
          mainWindow.webContents.send('notify-click', opts?.payload ?? null)
        }
      } catch { /* ignore */ }
    })
    n.show()
    return true
  } catch {
    return false
  }
})

// Игра, поставленная мастером репака, в папку, которую предложил лаунчер (expectedDir; у старых
// записей — папка игр + имя игры). Раньше лаунчер ждал, пока игрок сам укажет exe, хотя игра уже
// лежала там, куда он её направил. Установка считается законченной, когда есть exe игры и
// деинсталлятор (Inno Setup пишет unins000.exe в самом конце) или папка не менялась 2 минуты.
// extraDirs — где ещё искать (установщик без ключа папки, см. noDirWizardDirs); exited — мастер
// уже закрылся, установка точно закончена.
function wizardInstallDir(entry, extraDirs = [], exited = false) {
  const dirs = [entry.expectedDir, path.join(getGamesDir(), sanitizeName(entry.name) || ''), ...extraDirs].filter(Boolean)
  const taken = new Set(loadRegistry().filter((g) => g.id !== entry.id && g.installPath).map((g) => path.resolve(g.installPath).toLowerCase()))
  for (const dir of dirs) {
    if (!fs.existsSync(dir) || taken.has(path.resolve(dir).toLowerCase())) continue
    // в этой папке лежат сами установочные файлы (раздачу приняли за игру) — это не установка
    if (entry.sourcePath && (samePath(dir, entry.sourcePath) || isInside(entry.sourcePath, dir))) continue
    if (entry.setupPath && isInside(entry.setupPath, dir)) continue
    const exePath = rankGameExecutable(dir, entry.name)
    if (!exePath) continue
    let finished = false
    try {
      finished = exited || fs.readdirSync(dir).some((n) => /^(unins\d*|uninstall)\.exe$/i.test(n)) ||
        Date.now() - fs.statSync(dir).mtimeMs > 2 * 60 * 1000
    } catch { /* папку удаляют */ }
    if (finished) return { dir, exePath }
  }
  return null
}

function adoptWizardInstalls(onlyId, { dirs: extraDirs, exited = false } = {}) {
  let changed = false
  for (const entry of loadRegistry()) {
    if (onlyId && entry.id !== onlyId) continue
    if (entry.kind !== 'installer' || entry.exePath || entry.installPath) continue
    const found = wizardInstallDir(entry, extraDirs || (entry.wizardNoDir ? noDirWizardDirs(entry) : []), exited)
    if (!found) continue
    console.log('[Install] игра из мастера найдена:', found.exePath)
    const { expectedDir: _d, wizardNoDir: _w, ...rest } = entry
    noDirWizardSnapshots.delete(entry.id)
    // Папку выбрал установщик, а не лаунчер (например, «C:\Games\<Игра>»): при удалении игры
    // её файлы не стираем, а игроку сообщаем, куда она встала
    const managed = isInside(found.dir, getGamesDir())
    const next = { ...rest, installPath: found.dir, exePath: found.exePath, managed }
    if (!managed) {
      showLauncherToast({
        kind: 'game', title: 'Игра установлена не в папку лаунчера', icon: '', payload: null,
        body: `«${installerModule.gameDisplayName(entry)}» установлена в ${found.dir}`,
      })
    }
    // установка закончена — установочные файлы больше не нужны (как при ручном выборе exe)
    if (next.sourcePath && !isInside(found.exePath, next.sourcePath)) {
      dropDownload(entry.id, next.sourcePath).catch(() => {})
      delete next.sourcePath
      delete next.setupPath
    }
    registerGame(next)
    sendInstallProgress({ gameId: entry.id, catalogId: entry.catalogId || 0, phase: 'done', percent: 100 })
    changed = true
  }
  return changed
}

// Пока открыт мастер (и некоторое время после: Inno передаёт работу копии во временной папке
// и сам установщик завершается сразу), проверяем предложенную папку
function watchWizardInstall(id) {
  const started = Date.now()
  const timer = setInterval(() => {
    const entry = loadRegistry().find((g) => g.id === id)
    if (!entry || entry.exePath || Date.now() - started > 3 * 60 * 60 * 1000) { clearInterval(timer); return }
    // найдено — sendInstallProgress('done') внутри обновит карточку игры
    if (adoptWizardInstalls(id)) clearInterval(timer)
  }, 15000)
}

// --- Мастер установщика, которому нельзя передать папку ---
// Inno Setup и NSIS принимают папку ключом, остальные (собственные установщики SKIDROW/CODEX и
// т. п.) ставят игру в свою папку, обычно «C:\Games\<Игра>». Раньше лаунчер ждал игру только в
// своей папке и не находил её: игра висела «не установленной». Теперь путь лаунчера копируется в
// буфер обмена (игрок может вставить его в мастер), а после закрытия мастера лаунчер ищет игру
// по новой записи «Установленных приложений» и в «<диск>:\Games\<Игра>».

// id → ключи записей «Установленных приложений» до запуска мастера
const noDirWizardSnapshots = new Map()
// id игр, чей мастер ещё открыт: пока он работает, чужие папки не берём (игра докачивается в них,
// а после «усыновления» лаунчер убирает установочные файлы)
const runningWizards = new Set()

// Запустить мастер установщика с папкой лаунчера (если установщик её принимает)
async function startWizard(id, installerPath, suggestedDir) {
  const dirArgs = wizardDirArgs(detectInstallerType(installerPath), suggestedDir)
  const noDir = !dirArgs
  if (noDir) {
    try {
      const apps = await uninstallEntry.listUninstallLocations()
      noDirWizardSnapshots.set(id, new Set(apps.map((a) => a.key.toLowerCase())))
    } catch { /* без снимка найдём по названию */ }
    try { clipboard.writeText(suggestedDir) } catch { /* буфер занят */ }
  }
  const launchRes = await launchInstaller(installerPath, dirArgs || [])
  if (noDir && launchRes?.ok) runningWizards.add(id)
  return { launchRes, noDir }
}

// После запуска мастера (запись игры уже в реестре): следим за папкой, по закрытии мастера ищем игру
function followWizard(id, catalogId, pid) {
  watchWizardInstall(id)
  sendInstallProgress({ gameId: id, catalogId: catalogId || 0, phase: 'installer', percent: -1 })
  waitProcessExit(pid).then(async (exited) => {
    runningWizards.delete(id)
    await locateNoDirWizardInstall(id, exited).catch(() => false)
    const cur = loadRegistry().find((g) => g.id === id)
    if (cur && !cur.exePath) sendInstallProgress({ gameId: id, catalogId: catalogId || 0, phase: 'idle', percent: -1 })
  })
}

const looseName = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

// Папка появилась или менялась после начала установки (а не старая игра с тем же названием)
function changedSince(dir, since) {
  try {
    const st = fs.statSync(dir)
    return Math.max(st.birthtimeMs, st.mtimeMs) >= since
  } catch { return false }
}

// Быстрый поиск без реестра: «<диск>:\Games\<Игра>»
function noDirWizardDirs(entry) {
  if (runningWizards.has(entry.id)) return []
  const since = (entry.installedAt || 0) - 60 * 1000
  return defaultWizardDirs(entry).filter((d) => changedSince(d, since))
}

// Полный поиск: новые записи «Установленных приложений» (сначала — с названием игры), записи
// с названием игры, затем «<диск>:\Games\<Игра>»
async function locateNoDirWizardInstall(id, exited = false) {
  const entry = loadRegistry().find((g) => g.id === id)
  if (!entry?.wizardNoDir || entry.exePath || entry.installPath || runningWizards.has(id)) return false
  const names = gameNameVariants(entry).map(looseName)
  const since = (entry.installedAt || 0) - 60 * 1000
  const before = noDirWizardSnapshots.get(id)
  const named = []
  const other = []
  for (const a of await uninstallEntry.listUninstallLocations().catch(() => [])) {
    if (!a.dir) continue
    const isNew = !!before && !before.has(a.key.toLowerCase())
    if (names.includes(looseName(a.name)) && (isNew || changedSince(a.dir, since))) named.push(a.dir)
    else if (isNew) other.push(a.dir)
  }
  const dirs = [...new Set([...named, ...noDirWizardDirs(entry), ...other])]
  return adoptWizardInstalls(id, { dirs, exited })
}

// Мастер закрыли, пока лаунчер не работал: ищем такие игры один раз за запуск
const locatedAfterRestart = new Set()
function locatePendingNoDirWizards() {
  for (const entry of loadRegistry()) {
    if (!entry.wizardNoDir || entry.exePath || entry.installPath || locatedAfterRestart.has(entry.id)) continue
    if (runningWizards.has(entry.id) || noDirWizardSnapshots.has(entry.id)) continue
    locatedAfterRestart.add(entry.id)
    locateNoDirWizardInstall(entry.id).catch(() => {})
  }
}

// Название из каталога для уже установленных игр (рендерер знает его по catalogId из библиотеки)
ipcMain.handle('set-game-title', (e, id, title) => {
  const value = String(title || '').trim().slice(0, 200)
  const entry = loadRegistry().find((g) => g.id === id)
  if (!entry || !value || entry.title === value) return false
  registerGame({ ...entry, title: value })
  return true
})

// Игры, идущие прямо сейчас: окно, перезагруженное во время игры, восстанавливает статус «Играет в …»
ipcMain.handle('running-games', () => playtime.runningGames())

ipcMain.handle('installed-games', () => {
  adoptWizardInstalls()
  locatePendingNoDirWizards()
  return loadRegistry()
})
ipcMain.handle('launch-game', async (e, id, opts = {}) => {
  let entry = loadRegistry().find(g => g.id === id)
  if (entry?.installPath) await unblockFolder(entry.installPath)
  // Файл запуска пропал (чаще всего — антивирус убрал в карантин лаунчер сетевого фикса):
  // ищем exe игры заново, чтобы кнопка «Играть» не ломалась навсегда
  // Записан не exe игры, а утилита или установщик (старые версии ставили репак FitGirl как готовую
  // игру с файлом запуска MD5/QuickSFV.EXE) — тоже ищем заново
  // скрипт-запускалка (Start.bat) — тоже правильный файл запуска, не выбираем вместо него exe
  const badExe = !entry?.exePath || !fs.existsSync(entry.exePath) || !installerModule.isLaunchTarget(entry.exePath)
  if (entry?.installPath && badExe && fs.existsSync(entry.installPath)) {
    const found = rankGameExecutable(entry.installPath, entry.name)
    if (found) {
      console.warn('[Launch] файл запуска не подходит, выбран заново:', entry.exePath, '→', found)
      entry = { ...entry, exePath: found }
      registerGame(entry)
    } else if (entry.exePath && fs.existsSync(entry.exePath)) {
      return { error: 'Игра установлена не до конца: в её папке нет файла игры, только установочные файлы. Удалите игру и установите заново.' }
    }
  }
  // Защитник Windows убрал в карантин файлы из папки игры (чаще всего кряк steam_api.dll):
  // игра упадёт с системной ошибкой «не обнаружила steam_api.dll» — объясняем заранее
  if (entry?.installPath) {
    const removed = await defenderRemovals(entry.installPath)
    if (removed.length) return { defenderRemoved: removed, gameName: installerModule.gameDisplayName(entry) }
  }
  // Не хватает OpenAL / DirectX / Visual C++ — Windows иначе покажет «не обнаружила OpenAL32.dll»
  if (entry && !opts?.skipRedistCheck) {
    let missing = []
    try { missing = missingDlls.missingRedists(entry) } catch (err) { console.warn('[Launch] проверка библиотек не удалась:', err?.message) }
    if (missing.length) return { missingRedists: missing, gameName: installerModule.gameDisplayName(entry) }
  }
  // GOG-версия из репака: папки сохранений, которые создал бы установщик GOG (без них игры падают)
  if (entry?.installPath) {
    try { gogSavePaths.ensureGogSavePaths(entry.installPath) } catch { /* не мешаем запуску */ }
  }
  const res = await launchInstalledGame(entry)
  if (res?.ok && entry) startGameSession(entry, { viaButton: true })
  return res
})

// Установщик OpenAL / DirectX / Visual C++ из папки игры: только файл установщика известного
// пакета внутри папки этой игры (путь приходит из проверки перед запуском)
ipcMain.handle('run-redist', async (e, id, installerPath) => {
  const entry = loadRegistry().find(g => g.id === id)
  const file = typeof installerPath === 'string' ? path.resolve(installerPath) : ''
  const inside = (root) => !!root && file.toLowerCase().startsWith(path.resolve(root).toLowerCase() + path.sep)
  const known = missingDlls.REDISTS.some((r) => r.installer.test(path.basename(file)))
  if (!entry || !file || !known || !(inside(entry.installPath) || inside(entry.sourcePath)) || !fs.existsSync(file)) {
    return { error: 'Установщик не найден' }
  }
  const res = await launchInstaller(file)
  if (res?.ok && res.pid) await waitProcessExit(res.pid, 15 * 60 * 1000)
  return res
})

// Игра, запущенная кнопкой «Играть», закрылась быстрее этого — скорее всего, упала на старте.
// Процессы проверяются раз в 15 с, поэтому порог с запасом на одну-две проверки.
const QUICK_EXIT_MS = 40_000

// Игра закрылась. Если Windows записала отчёт о сбое (событие 1000 в журнале «Приложение») —
// показываем его игроку и поддержке в любом случае, сколько бы игра ни шла (раньше игрок искал его
// сам в eventvwr.msc). Без отчёта — только при закрытии сразу после запуска, как раньше.
async function reportGameExit(entry, startedAt) {
  const quick = Date.now() - startedAt <= QUICK_EXIT_MS
  let crash = null
  try {
    crash = await gameCrash.findCrashEvent({ installPath: entry.installPath, exePath: entry.exePath, sinceMs: startedAt })
    // отчёт Windows может появиться через пару секунд после выхода процесса
    if (!crash && quick) {
      await new Promise((r) => setTimeout(r, 4000))
      crash = await gameCrash.findCrashEvent({ installPath: entry.installPath, exePath: entry.exePath, sinceMs: startedAt })
    }
  } catch { /* журнал недоступен — покажем то, что есть */ }
  if (!crash && !quick) return
  // время сбоя — из отчёта Windows: выход процесса лаунчер замечает с опозданием до 15 с
  const endedAt = crash?.at && Number.isFinite(Date.parse(crash.at)) ? Date.parse(crash.at) : Date.now()
  const seconds = Math.max(1, Math.round((endedAt - startedAt) / 1000))
  let log = null
  try { log = gameExitLog.findGameErrorLog(entry.installPath, startedAt) } catch {}
  console.warn(crash ? '[Launch] игра аварийно завершилась:' : '[Launch] игра закрылась сразу после запуска:', entry.name, `${seconds} с`,
    crash ? `${crash.module} ${crash.code} (${crash.app} ${crash.appVersion})` : '', log ? `${log.file}: ${log.lines.join(' | ')}` : '')
  try {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.show()
      mainWindow.webContents.send('game-quick-exit', {
        id: entry.id,
        name: installerModule.gameDisplayName(entry),
        seconds,
        exe: entry.exePath ? path.basename(entry.exePath) : '',
        log,
        crash,
      })
    }
  } catch {}
}

ipcMain.handle('open-defender-history', async () => {
  try { await shell.openExternal('windowsdefender://threathistory/'); return true } catch {}
  try { await shell.openExternal('windowsdefender://threat/'); return true } catch { return false }
})

/**
 * Файлы из папки игры, которые Защитник Windows обнаружил и которых на месте больше нет
 * (карантин или удаление). Журнал читается без прав администратора; ответ — за 1–2 секунды.
 */
async function defenderRemovals(dir) {
  const root = path.resolve(dir).toLowerCase()
  const q = (s) => `'${String(s).replace(/'/g, "''")}'`
  const out = await runPs([
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    '$names = @{}; Get-MpThreat -ErrorAction SilentlyContinue | ForEach-Object { $names[[string]$_.ThreatID] = $_.ThreatName }',
    `$root = ${q(root)}`,
    '$res = @(); Get-MpThreatDetection -ErrorAction SilentlyContinue | ForEach-Object { $d = $_; foreach ($r in $d.Resources) {',
    '  $f = $r -replace "^[a-z]+:_", ""',
    '  if ($f.ToLower().StartsWith($root + "\\") -and -not (Test-Path -LiteralPath $f)) {',
    '    $res += [pscustomobject]@{ file = $f; threat = $names[[string]$d.ThreatID]; at = $d.InitialDetectionTime.ToString("o") } } } }',
    '$res | Sort-Object file -Unique | ConvertTo-Json -Compress',
  ].join('\n'), 8000)
  if (!out) return []
  try {
    const list = JSON.parse(out)
    return (Array.isArray(list) ? list : [list])
      .filter((x) => x?.file)
      .map((x) => ({ file: path.relative(dir, x.file) || x.file, threat: x.threat || '', at: x.at || '' }))
  } catch { return [] }
}

// Игра запущена (кнопкой «Играть» или в обход лаунчера): учёт времени, статус «Играет в …», события
function startGameSession(entry, { viaButton = false } = {}) {
  if (!entry || playtime.isTracked(entry.id)) return
  const startedAt = Date.now()
  registerGame({ ...entry, lastPlayedAt: startedAt })
  // Учёт времени игры: process-watcher растит playtimeMs, пока процесс жив
  const stopAchievements = watchAchievements(entry)
  playtime.track({ ...entry, lastPlayedAt: Date.now() }, () => {
    stopAchievements()
    // игра закрылась — сообщим рендереру (сброс статуса «Играет в …» + отчёт сессии)
    try { mainWindow?.webContents.send('game-state', { running: false, name: installerModule.gameDisplayName(entry), id: entry.id, catalogId: entry.catalogId || 0 }) } catch {}
    onGameExited(entry)
    // запуск из лаунчера, а игра почти сразу закрылась — объясняем игроку, а не молчим
    if (viaButton) void reportGameExit(entry, startedAt)
  })
  // запущена — статус «Играет в …» для друзей + начало отсчёта сессии
  try { mainWindow?.webContents.send('game-state', { running: true, name: installerModule.gameDisplayName(entry), id: entry.id, catalogId: entry.catalogId || 0 }) } catch {}
  onGameStarted(entry)
}

// Игры, запущенные в обход лаунчера (ярлык на рабочем столе, exe из папки): раз в 30 секунд
// смотрим список процессов и, если там exe установленной игры, считаем время и статус «В игре»
// так же, как после кнопки «Играть».
const EXTERNAL_GAME_SCAN_MS = 30_000
let externalScanBusy = false
async function scanExternalGameLaunches() {
  if (externalScanBusy) return
  const games = loadRegistry().filter((g) => g.exePath && !playtime.isTracked(g.id))
  if (games.length === 0) return
  externalScanBusy = true
  try {
    // дешёвая проверка по именам exe (tasklist); PowerShell с путями — только если exe игры запущен
    const names = await playtime.listProcessNames()
    if (names && !games.some((g) => names.has(path.basename(String(g.exePath)).toLowerCase()))) return
    const procs = await playtime.listProcesses()
    for (const g of games) {
      if (procs.some((p) => playtime.isGameProcess(p, g))) {
        console.log('[Playtime] игра запущена не из лаунчера:', g.name)
        startGameSession(g)
      }
    }
  } catch { /* список процессов недоступен — попробуем в следующий раз */ } finally {
    externalScanBusy = false
  }
}
// ==========================================================

// --- Достижения Steam из файлов эмулятора в репаке (см. electron/achievements.cjs) ---
// appid игры Steam знает рендерер (ссылка на магазин в каталоге): страница игры сообщает его,
// и он запоминается в записи установленной игры — чтобы следить за достижениями во время игры.
function watchAchievements(entry) {
  const cur = loadRegistry().find((g) => g.id === entry.id) || entry
  const appId = Number(cur.steamAppId) || 0
  if (!appId) return () => {}
  const catalogId = Number(cur.catalogId) || 0
  return achievements.watch(appId, cur.installPath || '', (unlocked) => {
    try { mainWindow?.webContents.send('achievements-unlocked', { id: entry.id, catalogId, appId, name: cur.name, unlocked }) } catch { /* окно закрыто */ }
  })
}
ipcMain.handle('achievements-read', (e, { id, appId } = {}) => {
  const entry = id != null ? loadRegistry().find((g) => g.id === id) : null
  const app_ = Number(appId) || Number(entry?.steamAppId) || 0
  if (!app_) return { files: [], unlocked: [] }
  try {
    const res = achievements.read(app_, entry?.installPath || '')
    if (!res.files.length && entry?.installPath) res.build = achievementsBuild(entry.installPath)
    return res
  } catch (err) { return { files: [], unlocked: [], error: String(err?.message || err) } }
})

/**
 * Сборка, которой некуда писать достижения Steam: без steam_api*.dll эмулятора Steam нет.
 * 'gog' — GOG-версия (goggame-*.info в корне): Galaxy SDK без клиента GOG ничего не сохраняет;
 * 'no-steam' — другая DRM-free сборка; null — Steam API есть (файл появится после первого достижения).
 */
function achievementsBuild(installPath) {
  if (crackCheck.scan(installPath).dlls.length) return null
  let gog = false
  try { gog = fs.readdirSync(installPath).some((n) => /^goggame-\d+\.info$/i.test(n)) } catch { /* нет папки */ }
  return gog ? 'gog' : 'no-steam'
}
ipcMain.handle('achievements-bind', (e, { id, appId, catalogId } = {}) => {
  const entry = loadRegistry().find((g) => g.id === id)
  const app_ = Number(appId) || 0
  const cat = Number(entry?.catalogId) || Number(catalogId) || 0
  if (!entry || !app_ || (Number(entry.steamAppId) === app_ && Number(entry.catalogId) === cat)) return false
  registerGame({ ...entry, steamAppId: app_, catalogId: cat })
  return true
})

// Подготовить эмулятор Goldberg / GSE в установленной игре к достижениям (см. electron/emuConfig.cjs):
// старый Goldberg без достижений → фикс из папки игры, если он там лежит (MiSideFix), и недостающие
// steam_settings\achievements.json и steam_appid.txt из списка достижений с сервера.
// Пока игра запущена, файлы эмулятора не трогаем.
ipcMain.handle('achievements-prepare', async (e, { id, appId, achievements: list } = {}) => {
  const entry = loadRegistry().find((g) => g.id === id)
  const app_ = Number(appId) || 0
  if (!entry?.installPath || !app_ || !Array.isArray(list)) return { written: [], upgraded: '' }
  if (playtime.isTracked(entry.id)) return { written: [], upgraded: '', skipped: 'игра запущена' }
  try {
    let upgraded = ''
    if (emuConfig.hasOutdatedGoldberg(entry.installPath)) {
      const up = await upgradeOutdatedEmu(entry.installPath, [entry.installPath])
      if (up.status === 'applied') upgraded = up.label
    }
    const res = emuConfig.prepareAchievements(entry.installPath, app_, list.slice(0, 2000))
    if (res.written.length) console.log('[Achievements] настройки эмулятора дописаны:', res.written.join(', '))
    return { ...res, upgraded }
  } catch (err) {
    return { written: [], upgraded: '', error: String(err?.message || err) }
  }
})

/**
 * Кряк после установки: есть — ничего не делаем; нет, но в раздаче лежит ровно один кряк —
 * ставим его; кряков несколько — даём выбрать игроку (status 'choose'); нет нигде — 'steam-only'.
 * Особый случай: в игре старый Goldberg, который не сохраняет достижения, а в раздаче лежит фикс
 * с эмулятором, который умеет (MiSide: Goldberg 2019 в игре, GSE в папке MiSideFix), — ставим фикс.
 */
async function resolveCrack(target, roots) {
  const check = await crackCheck.check(target).catch(() => ({ status: 'unknown' }))
  if (check.status === 'ok') return upgradeOutdatedEmu(target, roots)
  if (check.status !== 'steam-only') return { status: check.status }
  const options = crackApply.findCracks(roots)
  if (options.length === 1) {
    const res = await crackApply.apply(options[0], target, getBundled7z())
    if (res.ok) {
      console.log('[Crack] установлен автоматически:', options[0].label, '→', target)
      return { status: 'applied', label: res.label }
    }
    console.warn('[Crack] не удалось поставить', options[0].label + ':', res.error)
    return { status: 'steam-only', applyError: res.error }
  }
  if (options.length > 1) return { status: 'choose', options: options.map(({ id, label, path: p, kind }) => ({ id, label, path: p, kind })) }
  return { status: 'steam-only' }
}

/** Старый Goldberg в игре → фикс из раздачи с эмулятором, который сохраняет достижения */
async function upgradeOutdatedEmu(target, roots) {
  try {
    if (!emuConfig.hasOutdatedGoldberg(target)) return { status: 'ok' }
    const fixes = crackApply.findCracks(roots).filter((c) => c.kind === 'dir' && emuConfig.dirHasAchievementEmu(c.path))
    if (fixes.length !== 1) return { status: 'ok' } // нечего ставить или непонятно, какой
    const res = await crackApply.apply(fixes[0], target, getBundled7z())
    if (res.ok) {
      console.log('[Crack] старый Goldberg заменён фиксом из раздачи:', fixes[0].label, '→', target)
      return { status: 'applied', label: res.label }
    }
    console.warn('[Crack] не удалось поставить фикс', fixes[0].label + ':', res.error)
  } catch (err) {
    console.warn('[Crack] проверка эмулятора не удалась:', err?.message || err)
  }
  return { status: 'ok' }
}

/** Поля записи игры и ответа установки по итогу resolveCrack */
function crackFields(crack) {
  if (!crack) return {}
  return {
    ...(crack.status !== 'unknown' ? { crackChecked: CRACK_CHECK_VERSION } : {}),
    ...(crack.status === 'steam-only' ? { crackMissing: true } : {}),
    ...(crack.status === 'choose' ? { crackOptions: crack.options } : {}),
    ...(crack.status === 'applied' ? { crackApplied: crack.label } : {}),
  }
}

// Версия проверки кряка: при изменении правил проверки — увеличить, и игры перепроверятся
// (2 — проверка видит steam_api64.dll в глубоких папках игр на Unreal)
const CRACK_CHECK_VERSION = 2

// Разовая проверка кряка у игр, установленных тихо раньше (до появления проверки после установки)
async function checkInstalledCracks() {
  // игры, добавленные игроком со своего диска (kind external), часто куплены — кряк у них не ищем
  for (const g of loadRegistry().filter((x) => x.exePath && x.installPath && x.kind !== 'external' && x.crackChecked !== CRACK_CHECK_VERSION && !x.crackApplied)) {
    const res = await crackCheck.check(g.installPath).catch(() => ({ status: 'unknown' }))
    if (res.status === 'unknown') continue
    const cur = loadRegistry().find((x) => x.id === g.id)
    if (!cur) continue
    registerGame({ ...cur, crackChecked: CRACK_CHECK_VERSION, ...(res.status === 'steam-only' && !cur.crackDismissed ? { crackMissing: true } : {}) })
    if (res.status === 'steam-only') console.warn('[CrackCheck] без кряка:', g.name)
  }
}

// --- Облачные сохранения (логика «когда и что синхронизировать» — в рендерере, src/api/cloudSaves.ts) ---
ipcMain.handle('cloud-saves-locate', (e, opts) => cloudSaves.locate(app, opts || {}))
ipcMain.handle('cloud-saves-pack', async (e, args) => {
  // args: путь папки (старый вызов) или { dirs, gameDir }
  const { dirs, gameDir } = typeof args === 'string' ? { dirs: [args], gameDir: '' } : (args || {})
  try { return { ok: true, ...(await cloudSaves.pack(app, getBundled7z(), dirs || [], gameDir || '')) } } catch (err) { return { error: err.message || String(err) } }
})
ipcMain.handle('cloud-saves-upload', async (e, { url, file, contentType }) => {
  try { await cloudSaves.upload(url, file, contentType); return { ok: true } } catch (err) { return { error: err.message || String(err) } } finally { cloudSaves.removeTemp(file) }
})
ipcMain.handle('cloud-saves-remove-temp', (e, file) => { cloudSaves.removeTemp(file); return true })
ipcMain.handle('cloud-saves-restore', async (e, { url, dir, dirs, label, gameDir }) => {
  let file = ''
  try {
    file = await cloudSaves.download(app, url)
    return { ok: true, ...(await cloudSaves.restore(app, getBundled7z(), file, dirs?.length ? dirs : [dir], label, gameDir || '')) }
  } catch (err) {
    return { error: err.message || String(err) }
  } finally {
    cloudSaves.removeTemp(file)
  }
})
ipcMain.handle('cloud-saves-pick-dir', async () => {
  const res = await dialog.showOpenDialog(mainWindow, { title: 'Папка сохранений игры', properties: ['openDirectory'] })
  return res.canceled || !res.filePaths?.length ? null : res.filePaths[0]
})
ipcMain.handle('cloud-saves-open-dir', (e, dir) => (dir ? shell.openPath(dir) : null))

// Диалог выбора exe игры (как «Расположение» в Hydra)
ipcMain.handle('pick-exe', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Выберите исполняемый файл игры',
    properties: ['openFile'],
    filters: [
      // .bat / .cmd — запускалки сборок («Запустить Start.bat»)
      { name: 'Игра или запускалка (.exe, .bat, .cmd)', extensions: ['exe', 'bat', 'cmd'] },
      { name: 'Все файлы', extensions: ['*'] },
    ],
  })
  if (res.canceled || !res.filePaths?.length) return null
  pickedExePaths.add(path.normalize(res.filePaths[0]).toLowerCase())
  return res.filePaths[0]
})

// Игра, которая уже стоит на компьютере (поставлена без лаунчера): игрок указывает её exe, и она
// попадает в библиотеку как установленная. Папку лаунчер не создавал — и никогда её не удаляет
// (kind 'external', managed: false): «Удалить» убирает только запись.
ipcMain.handle('add-local-game', (e, { catalogId, exePath, title } = {}) => {
  // exe игры или скрипт-запускалка (.bat / .cmd)
  if (!exePath || !fs.existsSync(exePath) || !/\.(exe|bat|cmd)$/i.test(exePath)) return { error: 'Выберите exe игры или её запускалку (.bat)' }
  const normExe = path.normalize(exePath).toLowerCase()
  if (!pickedExePaths.has(normExe)) return { error: 'Выберите exe через окно выбора файла' }
  if (/\.exe$/i.test(exePath) && installerModule.isInstallerStub(exePath)) {
    return { error: 'Это установщик, а не сама игра. Установите игру и укажите exe из папки, куда она установлена.' }
  }
  const list = loadRegistry()
  const cid = Number(catalogId) || 0
  if (cid && list.some((g) => Number(g.catalogId) === cid && g.exePath)) {
    return { error: 'Эта игра уже есть среди установленных' }
  }
  if (list.some((g) => g.exePath && path.normalize(g.exePath).toLowerCase() === normExe)) {
    return { error: 'Этот exe уже привязан к другой игре в библиотеке' }
  }
  const installPath = findGameRootFromExe(exePath) || path.dirname(exePath)
  const entry = {
    id: 'local:' + crypto.createHash('md5').update(normExe).digest('hex').slice(0, 16),
    catalogId: cid,
    name: String(title || '').trim() || path.basename(installPath),
    ...(title ? { title: String(title).trim().slice(0, 200) } : {}),
    installPath,
    exePath,
    kind: 'external',
    managed: false,
    installedAt: Date.now(),
    playtimeMs: 0,
  }
  registerGame(entry)
  sendInstallProgress({ gameId: entry.id, catalogId: cid, phase: 'done', percent: 100 })
  return { ok: true, entry }
})

// Привязать выбранный exe к установленной игре
ipcMain.handle('set-game-exe', (e, id, exePath) => {
  const list = loadRegistry()
  const entry = list.find(g => g.id === id)
  if (!entry) return { error: 'Игра не найдена в реестре' }
  if (!exePath || !fs.existsSync(exePath) || !/\.(exe|bat|cmd)$/i.test(exePath)) {
    return { error: 'Выберите exe игры или её запускалку (.bat)' }
  }
  const normExe = path.normalize(exePath).toLowerCase()
  const insideGame = entry.installPath && normExe.startsWith(path.normalize(entry.installPath).toLowerCase() + path.sep)
  if (!pickedExePaths.has(normExe) && !insideGame) {
    return { error: 'Выберите exe через диалог «Указать файл игры»' }
  }
  entry.exePath = exePath
  // Игра стоит там, куда её поставил установщик: эту папку лаунчер не создавал и не удаляет
  if (!entry.installPath || (entry.kind === 'installer' && !entry.managed)) entry.installPath = path.dirname(exePath)
  // Установка закончена — установочные файлы больше не нужны, если игра не встала прямо в них
  const source = entry.sourcePath
  if (source && !isInside(exePath, source)) {
    delete entry.sourcePath
    delete entry.setupPath
    dropDownload(id, source).catch(() => {})
  }
  registerGame(entry)
  // Установка завершена вручную — карточка загрузки помечается как выполненная
  sendInstallProgress({ gameId: id, catalogId: entry.catalogId, phase: 'done', percent: 100 })
  return { ok: true, entry }
})
ipcMain.handle('create-shortcut', (e, id) => {
  const entry = loadRegistry().find(g => g.id === id)
  if (!entry?.exePath) return { error: 'Игра не установлена' }
  return createDesktopShortcut(entry.name, entry.exePath)
})
// Можно ли стереть папку игры. Раньше удалялась любая installPath: для игры со своим установщиком
// это папка выбранного exe — например, Рабочий стол целиком.
function canDeleteInstallPath(entry) {
  if (!entry?.installPath || isProtectedPath(entry.installPath, protectedDownloadDirs())) return false
  // игра, добавленная игроком со своего диска: её файлы лаунчер не трогает никогда
  if (entry.kind === 'external') return false
  if (entry.managed) return true
  // старые записи без пометки: только папки внутри папки игр лаунчера (в том числе прежней)
  return entry.kind !== 'installer' &&
    [getGamesDir(), ...legacyDirs('legacyInstallDirs')].some((dir) => isInside(entry.installPath, dir))
}

// После тихой установки не нашлось кряка (см. electron/crackCheck.cjs): переустановить игру
// с мастером репака, где игрок сам выберет «Crack version». Установщик сохранён в setupPath.
ipcMain.handle('install-reinstall-wizard', async (e, id) => {
  const entry = loadRegistry().find((g) => g.id === id)
  if (!entry?.setupPath || !fs.existsSync(entry.setupPath)) {
    return { error: 'Установщик не сохранился — удалите игру и скачайте её заново' }
  }
  // убираем тихую установку: деинсталлятор репака (и запись в «Установленных приложениях») и папку
  if (entry.installPath && canDeleteInstallPath(entry) && fs.existsSync(entry.installPath)) {
    try { await uninstallEntry.removeUninstallEntries(entry.installPath) } catch (err) { console.warn('[Reinstall]', err?.message || err) }
    await fs.promises.rm(entry.installPath, { recursive: true, force: true }).catch(() => {})
  }
  // В мастере подставляем папку игр лаунчера: там лаунчер найдёт игру сам и при удалении сотрёт её
  // целиком (репаки по умолчанию предлагают Program Files или папку Steam)
  const suggestedDir = uniqueDest(path.join(getGamesDir(), sanitizeName(entry.name) || 'Game'))
  const { launchRes, noDir } = await startWizard(id, entry.setupPath, suggestedDir)
  if (launchRes?.error) return { error: 'Не удалось запустить установщик: ' + launchRes.error }
  const { crackMissing: _c, silent: _s, managed: _m, crackOptions: _o, wizardNoDir: _w, ...rest } = entry
  registerGame({
    ...rest, installPath: '', exePath: null, kind: 'installer', expectedDir: suggestedDir,
    ...(noDir ? { wizardNoDir: true, installedAt: Date.now() } : {}),
  })
  followWizard(id, entry.catalogId, launchRes.pid)
  return { ok: true, suggestedDir, gamesDir: getGamesDir(), noDir }
})
// Установка из сохранённого установщика: игра в библиотеке, но вместо неё лежит установщик
// (раздачу приняли за готовую игру — exe оказался установщиком Inno Setup с «игровым» именем).
// Ставим тихо в папку игр, как обычный репак; не получилось — открываем мастер.
ipcMain.handle('install-from-setup', async (e, id) => {
  const entry = loadRegistry().find((g) => g.id === id)
  if (!entry?.setupPath || !fs.existsSync(entry.setupPath)) {
    return { error: 'Установщик не сохранился — удалите игру и скачайте её заново' }
  }
  if (installingIds.has(id)) return { error: 'Установка уже идёт' }
  installingIds.add(id)
  const catalogId = entry.catalogId || 0
  const gamesDir = getGamesDir()
  const name = sanitizeName(entry.title || entry.name) || 'Game'
  const source = entry.sourcePath || path.dirname(entry.setupPath)
  try {
    const type = detectInstallerType(entry.setupPath)
    if (type) {
      const noSpace = await checkFreeSpace(source, gamesDir, 2)
      if (noSpace) return { error: noSpace }
      const target = uniqueDest(path.join(gamesDir, name))
      sendInstallProgress({ gameId: id, catalogId, phase: 'install', percent: -1, silent: true })
      const sizeTimer = setInterval(async () => {
        sendInstallProgress({ gameId: id, catalogId, phase: 'install', percent: -1, silent: true, bytes: await pathSize(target) })
      }, 3000)
      let res
      await pauseSeedingForInstall()
      try { res = await runInstallerSilently(entry.setupPath, type, target) } finally {
        clearInterval(sizeTimer)
        await resumeSeedingAfterInstall()
      }
      if (res.cancelled) {
        sendInstallProgress({ gameId: id, catalogId, phase: 'idle', percent: -1 })
        return { error: 'Установка отменена: установщику нужны права администратора' }
      }
      if (res.ok) {
        const exePath = rankGameExecutable(target, name)
        const crack = exePath ? await resolveCrack(target, [source]) : null
        const keepSetup = !exePath || crack?.status === 'steam-only' || crack?.status === 'choose'
        const { setupPath: _s, sourcePath: _p, crackMissing: _c, crackOptions: _o, crackChecked: _k, needsSetup: _n, ...rest } = entry
        registerGame({
          ...rest, installPath: target, managed: true, exePath, kind: 'installer', silent: true,
          ...(keepSetup ? { sourcePath: source, setupPath: entry.setupPath } : {}),
          ...crackFields(crack),
        })
        if (!keepSetup) await dropDownload(id, source)
        sendInstallProgress({ gameId: id, catalogId, phase: exePath ? 'done' : 'idle', percent: exePath ? 100 : -1 })
        return exePath ? { ok: true, exePath } : { ok: true, message: `Игра установлена в «${target}», но файл запуска не найден. Укажите exe на странице игры.` }
      }
      console.warn('[Install] тихая установка из установщика не удалась, открываем мастер:', res.error || `код ${res.code}`)
      if (isInside(target, gamesDir)) await fs.promises.rm(target, { recursive: true, force: true }).catch(() => {})
    }
    // мастер установщика: папку игр подставляем, лаунчер найдёт игру сам
    const suggestedDir = uniqueDest(path.join(gamesDir, name))
    const { launchRes, noDir } = await startWizard(id, entry.setupPath, suggestedDir)
    if (launchRes?.error) {
      sendInstallProgress({ gameId: id, catalogId, phase: 'idle', percent: -1 })
      return { error: 'Не удалось запустить установщик: ' + launchRes.error }
    }
    const { wizardNoDir: _w, ...rest } = entry
    registerGame({
      ...rest, installPath: '', exePath: null, kind: 'installer', expectedDir: suggestedDir,
      ...(noDir ? { wizardNoDir: true, installedAt: Date.now() } : {}),
    })
    followWizard(id, catalogId, launchRes.pid)
    return { ok: true, wizard: true, suggestedDir, noDir }
  } finally {
    installingIds.delete(id)
  }
})

// Игра «установлена» как портативная, а её exe — установщик (Inno Setup / NSIS с игровым именем):
// превращаем запись в «нужно установить», файлы установщика не трогаем
function fixInstallerMistakenForGame() {
  for (const g of loadRegistry()) {
    // portable — исходная ошибка; needsSetup с exe — запись, которую 0.1.21 вернул поиском после мастера
    const mistaken = (g.kind === 'portable' && !g.setupPath) || (g.needsSetup && g.exePath && samePath(g.exePath, g.setupPath || ''))
    if (!mistaken || !g.exePath) continue
    if (!fs.existsSync(g.exePath) || !installerModule.isInstallerStub(g.exePath)) continue
    console.warn('[Install] вместо игры записан установщик, нужна установка:', g.name)
    const { crackChecked: _k, crackMissing: _c, crackOptions: _o, ...rest } = g
    registerGame({
      ...rest, kind: 'installer', exePath: null, installPath: '',
      setupPath: g.exePath, sourcePath: g.sourcePath || g.installPath || path.dirname(g.exePath), needsSetup: true,
    })
  }
}

// Игрок выбрал один из нескольких кряков, найденных в раздаче
ipcMain.handle('install-apply-crack', async (e, id, optionId) => {
  const entry = loadRegistry().find((g) => g.id === id)
  const option = entry?.crackOptions?.find((o) => o.id === optionId)
  if (!entry || !option) return { error: 'Кряк не найден — скачайте игру заново' }
  if (!fs.existsSync(option.path)) return { error: 'Файлы кряка уже удалены — скачайте игру заново' }
  const res = await crackApply.apply(option, entry.installPath, getBundled7z())
  if (!res.ok) return { error: 'Не удалось поставить кряк: ' + res.error }
  const { crackOptions: _o, crackMissing: _m, sourcePath, setupPath: _s, ...rest } = entry
  registerGame({ ...rest, crackApplied: res.label, crackChecked: CRACK_CHECK_VERSION })
  // установка завершена — скачанные файлы больше не нужны
  if (sourcePath) await dropDownload(id, sourcePath)
  return { ok: true, label: res.label }
})

// Игрок решил оставить установку как есть: установочные файлы больше не нужны
ipcMain.handle('install-crack-dismiss', async (e, id) => {
  const entry = loadRegistry().find((g) => g.id === id)
  if (!entry) return false
  if (entry.sourcePath) await dropDownload(id, entry.sourcePath)
  const { sourcePath: _p, setupPath: _s, crackMissing: _c, crackOptions: _o, ...rest } = entry
  registerGame({ ...rest, crackDismissed: true })
  return true
})

// Стереть папку игры. Файлы, занятые другим процессом, Windows отпускает не сразу — повторяем
// несколько секунд. Возвращает код ошибки, если папка осталась, иначе пустую строку.
async function removeGameFolder(dir) {
  let code = ''
  for (let i = 0; i < 3; i++) {
    try {
      await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 2, retryDelay: 300 })
    } catch (err) {
      code = err?.code || 'ERROR'
    }
    if (!fs.existsSync(dir)) return ''
    await new Promise((r) => setTimeout(r, 1000))
  }
  console.warn('[Uninstall] папка игры не удалена:', dir, code)
  return code || 'ENOTEMPTY'
}

ipcMain.handle('uninstall-game', async (e, id) => {
  const entry = loadRegistry().find(g => g.id === id)
  const removable = canDeleteInstallPath(entry)
  // Игра, поставленная своим установщиком, записана в «Установленные приложения» Windows:
  // запускаем её деинсталлятор и убираем запись, иначе там остаётся игра без файлов
  let uninstallLeft = 0
  if (removable && fs.existsSync(entry.installPath)) {
    try {
      const res = await uninstallEntry.removeUninstallEntries(entry.installPath)
      uninstallLeft = res.cancelled ? 1 : (res.left || 0)
    } catch (err) {
      console.warn('[Uninstall] запись Windows не убрана:', err?.message || err)
    }
  }
  if (removable) {
    // Папку не стереть, пока в ней что-то открыто (запущенная игра, окно Проводника, деинсталлятор
    // репака, который ещё доудаляет свои файлы). Раньше ошибка глоталась, запись игры удалялась,
    // а файлы оставались на диске без игры в библиотеке. Теперь запись остаётся, пока папка цела.
    const left = await removeGameFolder(entry.installPath)
    if (left) return { error: 'files-busy', path: entry.installPath, code: left }
  }
  // Установщик так и не закончили: убираем установочные файлы
  if (entry?.sourcePath) await dropDownload(id, entry.sourcePath)
  removeGameEntry(id)
  // Файлы игры, поставленной своим установщиком, остаются: удалять их нужно её деинсталлятором
  if (uninstallLeft > 0) return { ok: true, uninstallEntryLeft: true }
  return removable || !entry?.installPath ? { ok: true } : { ok: true, keptFiles: true, path: entry.installPath }
})
ipcMain.handle('reveal-game', (e, id) => {
  const entry = loadRegistry().find(g => g.id === id)
  if (entry?.installPath) shell.showItemInFolder(entry.installPath)
  return { ok: true }
})
// Папка с дополнениями раздачи (DLC, Addition…): пути берутся из реестра, не от рендерера
ipcMain.handle('open-game-extras', async (e, id) => {
  const ex = loadRegistry().find(g => g.id === id)?.extras
  const dir = [ex?.distribution, ex?.extrasDir].find((p) => p && fs.existsSync(p))
  if (!dir) return { error: 'Папка с дополнительными файлами не найдена' }
  const err = await shell.openPath(dir)
  return err ? { error: err } : { ok: true }
})

/** Что показать игроку о дополнениях: названия, что из них можно запустить, инструкции (без путей) */
function extrasNotice(entry) {
  const ex = entry.extras || {}
  return {
    id: entry.id,
    name: installerModule.gameDisplayName(entry),
    items: ex.items || [],
    files: (ex.files || []).map((f) => ({ name: f.name, type: f.type, runnable: f.type === 'file' && /\.(exe|msi)$/i.test(f.path) })),
    instructions: (ex.instructions || []).map((i) => ({ name: i.name, readable: /\.(txt|nfo|md|html?)$/i.test(i.path) })),
    keptDistribution: !!ex.distribution,
  }
}

// Файл из дополнений или инструкция — по номеру из реестра. Установщик (.exe/.msi) запускается
// (игрок сам нажал «Запустить»), архив и папка показываются в проводнике, инструкция открывается
// во внешней программе.
ipcMain.handle('open-game-extra', async (e, { id, list, index } = {}) => {
  const ex = loadRegistry().find((g) => g.id === id)?.extras
  const item = (list === 'instruction' ? ex?.instructions : ex?.files)?.[Number(index)]
  if (!item?.path || !fs.existsSync(item.path)) return { error: 'Файл не найден — возможно, раздачу уже удалили' }
  if (list !== 'instruction' && item.type === 'file' && !/\.(exe|msi)$/i.test(item.path)) {
    shell.showItemInFolder(item.path)
    return { ok: true }
  }
  const err = await shell.openPath(item.path)
  return err ? { error: err } : { ok: true }
})

// Текст инструкции в нужной кодировке (Windows-1251, CP866, UTF-8/16) для просмотра в лаунчере
ipcMain.handle('read-game-instruction', async (e, { id, index } = {}) => {
  const item = loadRegistry().find((g) => g.id === id)?.extras?.instructions?.[Number(index)]
  if (!item?.path || !fs.existsSync(item.path)) return { error: 'Файл не найден — возможно, раздачу уже удалили' }
  try {
    return { name: item.name, ...repackExtras.readInstruction(item.path) }
  } catch (err) {
    return { error: String(err?.message || err) }
  }
})

// Окно дополнений для уже установленной игры (со страницы игры в библиотеке)
// У игр, установленных до появления инструкций, в реестре только названия дополнений: пути и
// инструкции ищутся заново там же (раздача и папка игры), пока они на месте, и запоминаются.
ipcMain.handle('get-game-extras', (e, id) => {
  let entry = loadRegistry().find((g) => g.id === id)
  if (!entry?.extras) return null
  if (!entry.extras.files) {
    try {
      const found = repackExtras.findRepackExtras({ dest: entry.installPath, contentPath: entry.extras.distribution || entry.sourcePath || '' })
      if (found.items.length) {
        entry = {
          ...entry,
          extras: {
            ...entry.extras,
            items: found.items.map((i) => i.name),
            files: found.items.map(({ name, path: p, type }) => ({ name, path: p, type })),
            instructions: found.instructions.map(({ name, path: p }) => ({ name, path: p })),
          },
        }
        registerGame(entry)
      }
    } catch { /* раздачу уже удалили — покажем, что знаем */ }
  }
  return extrasNotice(entry)
})

// --- АВТОПЕРЕВОД ИГР (офлайн, Bergamot): Ren'Py, RPG Maker MV/MZ — см. electron/translator ---
const translatorDataDir = () => path.join(app.getPath('userData'), 'translator')
const gameInstallPath = (id) => loadRegistry().find(g => g.id === id)?.installPath || null

// opts.serverKey — AES-ключ паков Unreal из карточки игры в каталоге (ручной ключ важнее)
ipcMain.handle('translator:status', (_e, id, opts) => {
  try {
    const { key, source } = translator.resolveKey(translatorDataDir(), id, opts?.serverKey)
    return translator.status(gameInstallPath(id), { aesKey: key, keySource: source })
  } catch (err) { return { supported: false, error: String(err?.message || err) } }
})
ipcMain.handle('translator:run', async (e, id, opts) => {
  const installPath = gameInstallPath(id)
  if (!installPath) return { error: 'Игра не установлена' }
  const send = (p) => { try { if (!e.sender.isDestroyed()) e.sender.send('translator-progress', { id, ...p }) } catch {} }
  try {
    const { key } = translator.resolveKey(translatorDataDir(), id, opts?.serverKey)
    const stats = await translator.translate({ installPath, dataDir: translatorDataDir(), aesKey: key, onProgress: send })
    return { ok: true, stats }
  } catch (err) {
    const error = String(err?.message || err)
    send({ phase: 'error', error, code: err?.code })
    return { error, code: err?.code }
  }
})
// Ручной AES-ключ паков игры (пустой — удалить); проверяется расшифровкой индекса
ipcMain.handle('translator:set-key', async (_e, id, key) => {
  const installPath = gameInstallPath(id)
  if (!installPath) return { error: 'Игра не установлена' }
  try { return await translator.setKey({ dataDir: translatorDataDir(), id, installPath, key }) } catch (err) { return { error: String(err?.message || err) } }
})
ipcMain.handle('translator:cancel', () => translator.cancel())
ipcMain.handle('translator:revert', async (_e, id) => {
  const installPath = gameInstallPath(id)
  if (!installPath) return { error: 'Игра не установлена' }
  try { return await translator.revert(installPath) } catch (err) { return { error: String(err?.message || err) } }
})

// --- ХРАНИЛИЩЕ: диски, размеры папок, диски загрузок и установки — electron/storage.cjs ---
// --- Автозапуск лаунчера вместе с Windows (HKCU Run, --hidden) ---
// getLoginItemSettings на Windows сравнивает запись с process.execPath и в
// некоторых сборках возвращает false даже при наличии ключа, поэтому читаем
// HKCU\...\Run напрямую.
function readLaunchAtLogin() {
  return new Promise((resolve) => {
    if (!app.isPackaged) { resolve(loadAppPaths().launchAtLogin === true); return }
    try {
      exec('reg query "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run"', { windowsHide: true }, (err, stdout) => {
        if (err || !stdout) { resolve(false); return }
        const exe = process.execPath.toLowerCase()
        const line = String(stdout).split(/\r?\n/).find((l) => l.toLowerCase().includes(exe))
        resolve(!!line && line.includes('--hidden'))
      })
    } catch { resolve(false) }
  })
}

ipcMain.handle('login-item:get', () => readLaunchAtLogin())

ipcMain.handle('login-item:set', async (_e, enabled) => {
  const on = !!enabled
  try {
    if (app.isPackaged) {
      app.setLoginItemSettings({
        openAtLogin: on,
        path: process.execPath,
        args: ['--hidden'],
        name: 'Lustre',
      })
    }
    saveAppPaths({ launchAtLogin: on })
  } catch (err) { console.error('[Main] setLoginItemSettings error:', err) }
  return await readLaunchAtLogin()
})

// --- Автообновления — electron/updater.cjs ---
// Обновление ставится, только когда не качаются и не ставятся игры (прерванная распаковка ломает игру)
function launcherBusy() {
  for (const rec of httpDownloads.values()) {
    if (rec.status === 'downloading') return true
  }
  return activeInstalls > 0
}

// --- ОКНА И ТРЕЙ: главное окно, настройки, друзья, сообщения, OAuth, IPC окон — electron/windows.cjs ---

// --- Сведения об устройстве (для привязки доверенных устройств) ---
function getDeviceInfo() {
  let id = ''
  try {
    const file = path.join(app.getPath('userData'), 'device-id')
    if (fs.existsSync(file)) id = fs.readFileSync(file, 'utf8').trim()
    if (!id) {
      id = crypto.randomUUID()
      fs.writeFileSync(file, id, 'utf8')
    }
  } catch (e) {
    console.error('[Main] device id error:', e)
  }
  const platform = `${os.type()} ${os.release()}`
  const name = os.hostname() || platform
  return { id, name, platform, version: app.getVersion() }
}

ipcMain.handle('get-device-info', () => getDeviceInfo())
// Состояние аппаратного ускорения: на слабой графике лаунчер предлагает упрощённый режим
ipcMain.handle('gpu-status', async () => {
  let feature = {}
  try { feature = app.getGPUFeatureStatus() } catch { /* GPU-процесс ещё не готов */ }
  let gpu = null
  try {
    const info = await app.getGPUInfo('basic')
    const list = Array.isArray(info?.gpuDevice) ? info.gpuDevice : []
    gpu = list.find((d) => d.active) || list[0] || null
  } catch { /* нет данных о видеокарте */ }
  return { feature, vendorId: gpu?.vendorId, deviceId: gpu?.deviceId, driver: gpu?.driverVersion }
})

// --- Демонстрация экрана ---
// Источник, выбранный пользователем в своём пикере (renderer). null — ничего не выбрано.
let pendingShareSourceId = null

// Список источников: экраны + окна, с миниатюрами и иконками приложений.
ipcMain.handle('desktop-sources', async () => {
  try {
    const sources = await desktopCapturer.getSources({
      types: ['screen', 'window'],
      thumbnailSize: { width: 320, height: 180 },
      fetchWindowIcons: true,
    })
    return sources.map((s) => ({
      id: s.id,
      name: s.name,
      thumbnail: s.thumbnail ? s.thumbnail.toDataURL() : '',
      appIcon: s.appIcon ? s.appIcon.toDataURL() : '',
      isScreen: s.id.startsWith('screen:'),
    }))
  } catch (e) {
    console.error('[Main] desktopCapturer error:', e)
    return []
  }
})

// Renderer сообщает, какой источник выбран (перед getDisplayMedia).
ipcMain.on('set-share-source', (_e, sourceId) => { pendingShareSourceId = sourceId || null })

// Весь системный звук включает голоса участников, которые воспроизводит сам лаунчер:
// они уходили в демонстрацию и слышались дважды. Поэтому захватываем всё, кроме процессов
// лаунчера (запущенные из него игры при этом слышно). Режим есть с Windows 10 2004.
function shareAudioDevice() {
  if (process.platform !== 'win32') return 'loopback'
  return Number(os.release().split('.')[2]) >= 19041 ? 'loopbackWithoutChrome' : 'loopback'
}

// Отдаём выбранный источник в getDisplayMedia вместо системного диалога.
function installDisplayMediaHandler(ses) {
  try {
    if (typeof ses.setDisplayMediaRequestHandler !== 'function') return
    ses.setDisplayMediaRequestHandler((request, callback) => {
      const id = pendingShareSourceId
      pendingShareSourceId = null
      desktopCapturer.getSources({ types: ['screen', 'window'] }).then((sources) => {
        const src = sources.find((s) => s.id === id) || sources[0]
        if (!src) { callback({}); return }
        if (!request.audioRequested) { callback({ video: src }); return }
        callback({ video: src, audio: shareAudioDevice() })
      }).catch(() => callback({}))
    })
  } catch (e) { console.error('[Main] setDisplayMediaRequestHandler error:', e) }
}

// --- APP ---
app.whenReady().then(() => {
  // после установки или обновления — вернуть пропавшие ярлыки на рабочем столе и в «Пуске»
  setTimeout(() => { try { shortcuts.ensureShortcuts() } catch (err) { console.warn('[Shortcuts]', err?.message || err) } }, 5_000)
  // игры, запущенные ярлыком или из папки, тоже учитываются (scanExternalGameLaunches)
  setTimeout(() => { void scanExternalGameLaunches() }, 15_000)
  setInterval(() => { void scanExternalGameLaunches() }, EXTERNAL_GAME_SCAN_MS)
  // Время в игре: начисляет process-watcher (не больше минуты за проверку), окно лишь отправляет его на сервер.
  // Так сон ПК, несколько игр сразу и перезагрузка окна больше не искажают счёт.
  playtime.onPlaytime((tickInfo) => {
    try { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('playtime-tick', tickInfo) } catch { /* окно закрыто */ }
  })
  powerMonitor.on('suspend', () => playtime.suspend())
  powerMonitor.on('resume', () => playtime.resume())
  try { markStorageSetupForExistingUsers() } catch (err) { console.warn('[Storage]', err?.message || err) }
  // игры, поставленные тихо до появления проверки кряка, проверяем один раз
  setTimeout(() => { void checkInstalledCracks() }, 20_000)
  try { fixInstallerMistakenForGame() } catch (err) { console.warn('[Install]', err?.message || err) }
  // Свои папки скачивания и установки больше не выбираются: переводим их на выбор диска
  try { migrateCustomPaths() } catch (err) { console.error('[Main] перенос настроек путей:', err) }
  // Игры теперь ставятся в C:\Lustre\Games: прежняя папка в AppData остаётся среди известных
  try { rememberOldGamesDir() } catch (err) { console.error('[Main] прежняя папка игр:', err) }
  // Локальный сервер перевода для Unity-игр (XUnity.AutoTranslator шлёт сюда тексты во время игры).
  // Слушает только 127.0.0.1; модель поднимается при первом запросе.
  translator.startServer(translatorDataDir()).catch((err) => console.error('[Translator] сервер перевода:', err?.message || err))
  // Разрешаем доступ к микрофону/камере (иначе getUserMedia падает и звонок сразу сбрасывается)
  try {
    // fullscreen — плеер трейлеров и ролики YouTube: без него кнопка «во весь экран» молча не срабатывала
    const allow = new Set(['fullscreen', 'media', 'audioCapture', 'videoCapture', 'display-capture', 'mediaKeySystem', 'notifications', 'clipboard-read', 'clipboard-sanitized-write'])
    session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => callback(allow.has(permission)))
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => allow.has(permission))
  } catch (e) { console.error('[Main] permission handler error:', e) }

  installDisplayMediaHandler(session.defaultSession)

  // Регистрируем протокол lustre:// (deep-link на установку/страницу игры)
  try {
    if (process.defaultApp && process.argv.length >= 2) {
      app.setAsDefaultProtocolClient('lustre', process.execPath, [path.resolve(process.argv[1])])
    } else {
      app.setAsDefaultProtocolClient('lustre')
    }
  } catch (e) { console.error('[Main] protocol register error:', e) }

  createTray()
  // Синхронизируем запись автозапуска с сохранённой настройкой (exe мог обновиться/переместиться)
  try {
    if (app.isPackaged) {
      app.setLoginItemSettings({
        openAtLogin: loadAppPaths().launchAtLogin === true,
        path: process.execPath,
        args: ['--hidden'],
        name: 'Lustre',
      })
    }
  } catch (e) { console.error('[Main] login item sync error:', e) }
  // Проверка обновлений (GitHub Releases) — до главного окна: при новой версии лаунчер
  // открывается сразу с окна обязательного обновления
  initAutoUpdates()
  createWindow()
  qbDecideMode().catch(() => {}).finally(() => {
    startStatusPolling()
    // Незавершённые торренты продолжают качаться сами, без захода в «Загрузки»
    if (qbIsManaged() && qbManaged.hasTorrents(qbProfileDir())) ensureManagedQb().catch(() => {})
  })

  // Запуск приложения по ссылке lustre://
  const initialDeepLink = extractDeepLink(process.argv)
  if (initialDeepLink) handleDeepLink(initialDeepLink)
  // Горячие клавиши оверлея регистрируются только на время игры (syncOverlayHotkeys):
  // постоянный глобальный перехват отбирал сочетание у всех остальных программ.
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })
})

// --- Рация (push-to-talk) вне окна лаунчера ---
// globalShortcut видит только нажатие, без отпускания, поэтому клавишу слушает uiohook.
// Хук общий (electron/keyHook.cjs, им же пользуется клавиша скриншота в оверлее): рация держит
// его, только пока включена, и в окна уходит лишь нажатие/отпускание выбранной клавиши —
// остальной ввод не передаётся никуда.
let pttTarget = null // { key } | { mouse }
let pttDown = false

// KeyboardEvent.code → имя клавиши uiohook
const PTT_KEY_ALIASES = {
  ControlLeft: 'Ctrl', ControlRight: 'CtrlRight', AltLeft: 'Alt', AltRight: 'AltRight',
  ShiftLeft: 'Shift', ShiftRight: 'ShiftRight', MetaLeft: 'Meta', MetaRight: 'MetaRight',
}
const PTT_MOUSE = { Mouse3: 3, Mouse4: 4, Mouse5: 5 }

function pttEmit(down) {
  if (pttDown === down) return
  pttDown = down
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send('ptt', down)
  }
}

const pttMatch = (e, kind) => pttTarget && (kind === 'key' ? pttTarget.key === e.keycode : pttTarget.mouse === e.button)
const PTT_HANDLERS = {
  keydown: (e) => { if (pttMatch(e, 'key')) pttEmit(true) },
  keyup: (e) => { if (pttMatch(e, 'key')) pttEmit(false) },
  mousedown: (e) => { if (pttMatch(e, 'mouse')) pttEmit(true) },
  mouseup: (e) => { if (pttMatch(e, 'mouse')) pttEmit(false) },
}

ipcMain.handle('ptt-set-key', async (_e, code) => {
  pttEmit(false)
  if (!code || typeof code !== 'string') {
    pttTarget = null
    keyHook.release('ptt')
    return false
  }
  const keys = keyHook.keys()
  if (!keys) return false
  if (PTT_MOUSE[code]) pttTarget = { mouse: PTT_MOUSE[code] }
  else {
    const name = PTT_KEY_ALIASES[code] || code.replace(/^Key/, '').replace(/^Digit/, '')
    const keycode = keys[name]
    if (keycode == null) { pttTarget = null; keyHook.release('ptt'); return false }
    pttTarget = { key: keycode }
  }
  return keyHook.acquire('ptt', PTT_HANDLERS)
})

app.on('will-quit', () => {
  globalShortcut.unregisterAll()
  translator.stopServer().catch(() => {})
  keyHook.stopAll()
})

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })


let qbStopRequested = false
app.on('before-quit', (e) => {
  if (statusInterval) clearTimeout(statusInterval)
  // встроенный qBittorrent закрываем вместе с лаунчером (см. shutdownManagedQbForQuit)
  if (qbStopRequested || !qbIsManaged() || !qbManaged.isManagedRunning()) return
  e.preventDefault()
  qbStopRequested = true
  // окна прячем сразу: пока qBittorrent сохраняет раздачи, выход не должен выглядеть зависшим
  for (const w of BrowserWindow.getAllWindows()) { try { if (!w.isDestroyed()) w.hide() } catch { /* ignore */ } }
  const done = () => app.quit()
  qb.shutdownManagedQbForQuit().then(done, done)
})
