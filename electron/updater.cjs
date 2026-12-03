// updater.cjs — обязательное автообновление лаунчера: проверка при запуске (главное окно ждёт
// результата), окно обновления #/update, загрузка через electron-updater, установка самообновлением
// (selfUpdate.cjs) или установщиком. Вынесено из main.js без изменения поведения.
//
// IPC регистрируется в registerIpc(), а не при загрузке модуля: main.js импортирует модули
// раньше, чем оборачивает ipcMain.handle/on проверкой отправителя (trustedSender).
// Обновление обязательное. При запуске лаунчер сначала сверяется с релизами: если вышла новая
// версия, вместо главного окна открывается окно обновления (#/update) с прогрессом загрузки и
// списком изменений релиза. Закрыть, отложить или отменить его нельзя — после загрузки лаунчер
// сам перезапускается в новую версию. Если GitHub не ответил (офлайн, таймаут) — пускаем в
// лаунчер, а обновление подхватит фоновая проверка. Работает только в собранной версии.
const { app, BrowserWindow, Notification } = require('electron')
const { autoUpdater } = require('electron-updater')
const path = require('node:path')
const fs = require('node:fs')
const selfUpdate = require('./selfUpdate.cjs')
const { getBundled7z, loadAppPaths, saveAppPaths } = require('./installer.cjs')

const cfg = {
  getMainWindow: () => null, // главное окно: открыть после проверки при запуске
  appIcon: undefined,         // иконка окна обновления и уведомления «последняя версия»
  isBusy: () => false,        // качаются или ставятся игры — установку обновления откладываем
  isQuitting: () => false,    // флаг выхода из main.js: окна не прячутся в трей
  setQuitting: () => {},
}

/** Вызвать из main.js до initAutoUpdates() */
function init(options) {
  Object.assign(cfg, options)
}

const UPDATE_CHECK_TIMEOUT_MS = 10_000 // столько главное окно ждёт ответа GitHub при запуске
const UPDATE_INSTALL_DELAY_MS = 5_000  // отсчёт «Перезапуск через N с» перед установкой
const UPDATE_RETRY_MS = 30_000         // автоповтор загрузки после ошибки
const UPDATE_BUSY_POLL_MS = 15_000     // пока качаются/ставятся игры — ждём и проверяем снова

let updateGate = false        // запуск: главное окно ждёт результата проверки
let updatePhase = 'idle'      // idle | checking | downloading | installing
let updateManualCheck = false // проверка из трея — сообщить, если обновлений нет
let updateDownloaded = null   // { version } — скачано, ждёт установки
let updateWindow = null
let updateGateTimer = null, updateRetryTimer = null, updateBusyTimer = null, updateInstallTimer = null
let lastUpdateState = { status: 'idle', version: null, notes: '', percent: 0, transferred: 0, total: 0, bytesPerSecond: 0, installAt: 0, error: '' }
let lastProgressSentAt = 0

function sendUpdateState(patch) {
  lastUpdateState = { ...lastUpdateState, ...patch }
  if (updateWindow && !updateWindow.isDestroyed()) {
    updateWindow.webContents.send('update-state', lastUpdateState)
  }
}

// Описание релиза с GitHub приходит HTML'ем — в окно отдаём чистый текст (без разметки и ссылок)
function releaseNotesToText(notes) {
  const parts = Array.isArray(notes) ? notes.map((n) => n?.note || '') : [notes || '']
  return parts.join('\n\n')
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\s*li[^>]*>/gi, '\n• ')
    .replace(/<\s*\/\s*(p|div|h[1-6]|ul|ol|li)\s*>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/[ \t]+\n/g, '\n').replace(/\n+(?=• )/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

function openUpdateWindow() {
  if (updateWindow && !updateWindow.isDestroyed()) {
    updateWindow.show()
    updateWindow.focus()
    return updateWindow
  }
  updateWindow = new BrowserWindow({
    width: 560, height: 560, minWidth: 560, minHeight: 560,
    frame: false, resizable: false, maximizable: false, minimizable: true,
    show: false, backgroundColor: '#050407', icon: cfg.appIcon,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false },
  })
  if (process.env.VITE_DEV_SERVER_URL) updateWindow.loadURL(`${process.env.VITE_DEV_SERVER_URL}#/update`)
  else updateWindow.loadFile(path.join(__dirname, '../dist/index.html'), { hash: '/update' })
  updateWindow.once('ready-to-show', () => { updateWindow?.show() })
  // Alt+F4 и «закрыть» с панели задач не прерывают обновление; выход из трея — можно
  updateWindow.on('close', (e) => { if (!cfg.isQuitting()) e.preventDefault() })
  updateWindow.on('closed', () => { updateWindow = null })
  return updateWindow
}

function closeUpdateWindow() {
  if (updateWindow && !updateWindow.isDestroyed()) updateWindow.destroy()
}

// Проверка при запуске завершилась без обновления — открываем лаунчер
function releaseUpdateGate() {
  clearTimeout(updateGateTimer)
  updateGateTimer = null
  if (!updateGate) return
  updateGate = false
  closeUpdateWindow()
  const mainWindow = cfg.getMainWindow()
  if (mainWindow && !mainWindow.isDestroyed() && !process.argv.includes('--hidden')) {
    mainWindow.show()
    mainWindow.focus()
  }
}

function startUpdateCheck({ manual = false } = {}) {
  if (!app.isPackaged || updatePhase !== 'idle') return
  updatePhase = 'checking'
  updateManualCheck = manual
  autoUpdater.checkForUpdates().catch(() => {}) // ошибка придёт в 'error'
}

// Скрипт самообновления запущен: процесс уходит, назад дороги нет. Раньше ошибка electron-updater
// в этот момент снимала флаг выхода (окна снова прятались в трей — выход отменялся) и обнуляла
// таймер установки, и следующий maybeInstallUpdate() запускал второй скрипт. Второй копировал файлы
// поверх уже перезапущенного лаунчера, получал robocopy 11 — и самообновление отключалось навсегда
// (так было 18.11 и 19.11). Теперь после запуска скрипта ошибки не откатывают выход, а повторной
// установки нет; если выход всё равно задержится — завершаемся принудительно.
const UPDATE_FORCE_EXIT_MS = 10_000
let selfUpdateApplying = false

// Повтор после ошибки: установка уже скачанного или загрузка заново
function retryUpdate() {
  if (selfUpdateApplying) return
  clearTimeout(updateRetryTimer)
  updateRetryTimer = null
  if (updateDownloaded) { maybeInstallUpdate(); return }
  sendUpdateState({ status: 'downloading', error: '', percent: 0, transferred: 0, total: 0, bytesPerSecond: 0 })
  updatePhase = 'idle'
  startUpdateCheck() // autoDownload: найденная версия сразу докачивается
}

// Установка — как только не качаются и не ставятся игры (прерванная распаковка ломает игру)
function maybeInstallUpdate() {
  if (selfUpdateApplying || !updateDownloaded || updateInstallTimer) return
  clearTimeout(updateBusyTimer)
  updateBusyTimer = null
  if (cfg.isBusy()) {
    if (lastUpdateState.status !== 'waiting') {
      sendUpdateState({ status: 'waiting', version: updateDownloaded.version, percent: 100 })
      openUpdateWindow()
    }
    updateBusyTimer = setTimeout(maybeInstallUpdate, UPDATE_BUSY_POLL_MS)
    return
  }
  updatePhase = 'installing'
  sendUpdateState({ status: 'ready', version: updateDownloaded.version, percent: 100, error: '', installAt: Date.now() + UPDATE_INSTALL_DELAY_MS })
  openUpdateWindow()
  updateInstallTimer = setTimeout(() => { void installDownloadedUpdate() }, UPDATE_INSTALL_DELAY_MS)
}

// Итог самообновления. Одна неудача (например, файлы были заняты) не отключает его навсегда:
// на обычный установщик (с запросом прав) переходим после двух неудач подряд, удача сбрасывает счёт.
const SELF_UPDATE_MAX_FAILURES = 2
const selfUpdateStatusFile = () => path.join(app.getPath('userData'), 'self-update-status.txt')
const selfUpdateLogFile = () => path.join(app.getPath('userData'), 'self-update.log')

function checkSelfUpdateResult() {
  // Самообновление отключалось после двух сбоев навсегда — и дальше каждое обновление шло через
  // установщик с запросом прав администратора. Установщик заново открывает папку на запись
  // (build/installer.nsh), поэтому после него (версия сменилась) пробуем самообновление снова
  const paths = loadAppPaths()
  if (paths.selfUpdateBroken && paths.selfUpdateBrokenVersion !== app.getVersion()) {
    console.log('[Update] версию обновил установщик — снова включаем самообновление')
    saveAppPaths({ selfUpdateBroken: false, selfUpdateFailures: 0, selfUpdateBrokenVersion: null })
  }
  const status = selfUpdate.readApplyStatus(selfUpdateStatusFile())
  if (!status) return
  try { fs.rmSync(selfUpdateStatusFile(), { force: true }) } catch { /* ignore */ }
  const failures = Number(loadAppPaths().selfUpdateFailures) || 0
  if (status.startsWith('failed')) {
    const next = failures + 1
    console.error(`[Update] самообновление не удалось (${next} подряд):`, status)
    saveAppPaths({ selfUpdateFailures: next, ...(next >= SELF_UPDATE_MAX_FAILURES ? { selfUpdateBroken: true, selfUpdateBrokenVersion: app.getVersion() } : {}) })
  } else if (failures) {
    saveAppPaths({ selfUpdateFailures: 0 })
  }
}

async function installDownloadedUpdate() {
  if (selfUpdateApplying) return
  cfg.setQuitting(true) // close-хэндлеры прячут окна в трей — разрешаем выход
  const installDir = path.dirname(process.execPath)
  const exeName = path.basename(process.execPath)
  const sevenZip = getBundled7z()
  // Как у Steam: лаунчер стоит в Program Files (x86), а папка открыта на запись — кладём новую версию
  // сами, без установщика и окна запроса прав администратора
  if (updateDownloaded.file && sevenZip && !loadAppPaths().selfUpdateBroken && selfUpdate.canSelfUpdate(installDir)) {
    // Частичная загрузка следующего обновления (blockmap) берёт неизменённые блоки из копии
    // текущего установщика в кэше (…-updater/installer.exe). Её обновляет только NSIS-установщик,
    // а самообновление его не запускает: в кэше оставался установщик старой версии, блоки не
    // сходились — и каждое обновление качалось целиком (~150 МБ вместо нескольких).
    try {
      const cacheDir = path.dirname(path.dirname(updateDownloaded.file)) // …-updater/pending/<файл> → …-updater
      if (path.basename(path.dirname(updateDownloaded.file)) === 'pending') {
        fs.copyFileSync(updateDownloaded.file, path.join(cacheDir, 'installer.exe'))
      }
    } catch (err) {
      console.warn('[Update] не удалось обновить кэш установщика для частичных обновлений:', err?.message || err)
    }
    try {
      const staging = path.join(selfUpdate.defaultWorkDir(), `v${updateDownloaded.version}`)
      await selfUpdate.extractAppPayload(updateDownloaded.file, staging, sevenZip, exeName)
      selfUpdate.spawnApplyHelper({
        staging, installDir, pid: process.pid, exeName,
        statusFile: selfUpdateStatusFile(), logFile: selfUpdateLogFile(),
      })
      selfUpdateApplying = true
      clearTimeout(updateRetryTimer)
      clearTimeout(updateBusyTimer)
      app.quit()
      // скрипт ждёт выхода этого процесса; если выход чем-то отменён или затянулся — не держим его
      setTimeout(() => {
        console.warn('[Update] выход затянулся — завершаемся принудительно, чтобы скрипт обновления продолжил')
        app.exit(0)
      }, UPDATE_FORCE_EXIT_MS)
      return
    } catch (err) {
      console.error('[Update] самообновление не подготовилось, ставим установщиком:', err?.message || err)
    }
  }
  autoUpdater.quitAndInstall(true, true) // тихая установка + автозапуск новой версии
}

// Сборка для персонала (с закрытым модулем админки) обновляется из своего канала:
// scripts/release.cjs кладёт её рядом с публичной как staff.yml, публичная читает latest.yml
function buildFlavor() {
  try {
    return JSON.parse(fs.readFileSync(path.join(app.getAppPath(), 'package.json'), 'utf8')).lustreFlavor || 'public'
  } catch {
    return 'public'
  }
}

// Обновления идут с зеркала на нашем сервере (app-update.yml, provider generic);
// запасной путь — релизы на GitHub того же канала
let updateUsingGithub = false
function githubUpdateFeed() {
  return buildFlavor() === 'staff'
    ? { provider: 'github', owner: 'DewesDeveloper', repo: 'LustreHub-releases', channel: 'staff' }
    : { provider: 'github', owner: 'dewesdeveloper', repo: 'lustre-launcher' }
}

// После самообновления установщик текущей версии остаётся в …-updater/pending, а кэш для
// частичных обновлений (installer.exe) — от старой версии. Кладём текущий установщик в кэш,
// чтобы следующее обновление скачивало только изменившиеся блоки.
function syncUpdaterInstallerCache() {
  try {
    const cacheDir = path.join(process.env.LOCALAPPDATA || path.join(app.getPath('home'), 'AppData', 'Local'), 'lustre-frontend-updater')
    const pending = path.join(cacheDir, 'pending')
    const info = JSON.parse(fs.readFileSync(path.join(pending, 'update-info.json'), 'utf8'))
    const file = path.join(pending, path.basename(String(info?.fileName || '')))
    if (!info?.fileName || !fs.existsSync(file)) return
    if (!String(info.fileName).includes(app.getVersion())) return // не установленная версия — не трогаем
    const cached = path.join(cacheDir, 'installer.exe')
    const st = fs.statSync(file)
    const cst = fs.existsSync(cached) ? fs.statSync(cached) : null
    if (!cst || cst.size !== st.size) {
      // переносим, а не копируем: установщик уже установленной версии в pending больше не нужен,
      // а держать две одинаковые копии по ~150 МБ незачем
      try { fs.renameSync(file, cached) } catch { fs.copyFileSync(file, cached) }
      console.log('[Update] кэш установщика для частичных обновлений обновлён до', app.getVersion())
    }
    // установленная версия больше не «ожидает установки»: убираем её из pending
    fs.rmSync(file, { force: true })
    fs.rmSync(path.join(pending, 'update-info.json'), { force: true })
  } catch { /* кэша нет или формат другой — обновление просто скачается целиком */ }
}

function initAutoUpdates() {
  if (!app.isPackaged) return
  checkSelfUpdateResult()
  syncUpdaterInstallerCache()
  if (buildFlavor() === 'staff') {
    autoUpdater.channel = 'staff'
    autoUpdater.allowDowngrade = false // установка channel включает его, откат версии не нужен
  }
  autoUpdater.autoDownload = true          // найденная версия качается сразу
  autoUpdater.autoInstallOnAppQuit = false // ставим сами, после отсчёта в окне обновления

  autoUpdater.on('error', (err) => {
    const message = err?.message || String(err)
    if (selfUpdateApplying) {
      // скрипт самообновления уже работает: ошибка не должна отменять выход и запускать установку снова
      console.warn('[Update] ошибка после запуска самообновления — пропускаю:', message)
      return
    }
    console.error('[Update] ошибка:', message)
    const phase = updatePhase
    // Зеркало на нашем сервере не ответило или оборвало загрузку — один раз пробуем GitHub
    if (!updateUsingGithub && (phase === 'checking' || phase === 'idle' || phase === 'downloading')) {
      updateUsingGithub = true
      console.warn('[Update] зеркало недоступно — переключаюсь на GitHub')
      autoUpdater.setFeedURL(githubUpdateFeed())
      autoUpdater.checkForUpdates().catch(() => {})
      return
    }
    if (phase === 'checking' || phase === 'idle') {
      // не достучались до релизов — не держим пользователя перед лаунчером
      updatePhase = 'idle'
      updateManualCheck = false
      releaseUpdateGate()
      return
    }
    if (phase === 'installing') {
      cfg.setQuitting(false)
      clearTimeout(updateInstallTimer)
      updateInstallTimer = null
    }
    updatePhase = 'downloading'
    sendUpdateState({ status: 'error', error: message })
    openUpdateWindow()
    clearTimeout(updateRetryTimer)
    updateRetryTimer = setTimeout(retryUpdate, UPDATE_RETRY_MS)
  })
  autoUpdater.on('update-not-available', () => {
    updatePhase = 'idle'
    releaseUpdateGate()
    closeUpdateWindow() // релиз мог пропасть, пока шёл повтор
    if (updateManualCheck) {
      updateManualCheck = false
      try {
        if (Notification.isSupported()) {
          new Notification({ title: 'Обновление Lustre', body: 'У вас последняя версия', icon: cfg.appIcon }).show()
        }
      } catch { /* ignore */ }
    }
  })
  autoUpdater.on('update-available', (info) => {
    clearTimeout(updateGateTimer) // при запуске лаунчер не откроется до перезапуска в новую версию
    updateGateTimer = null
    updateManualCheck = false
    updatePhase = 'downloading'
    sendUpdateState({
      status: 'downloading', version: info.version, notes: releaseNotesToText(info.releaseNotes),
      percent: 0, transferred: 0, total: 0, bytesPerSecond: 0, error: '',
    })
    openUpdateWindow()
  })
  autoUpdater.on('download-progress', (progress) => {
    const now = Date.now()
    if (now - lastProgressSentAt < 200 && progress.percent < 100) return // троттлинг ~5/сек
    lastProgressSentAt = now
    sendUpdateState({
      status: 'downloading',
      percent: progress.percent,
      transferred: progress.transferred,
      total: progress.total,
      bytesPerSecond: progress.bytesPerSecond,
    })
  })
  autoUpdater.on('update-downloaded', (info) => {
    updateDownloaded = { version: info.version, file: info.downloadedFile }
    maybeInstallUpdate()
  })

  // Проверка при запуске — сразу; главное окно ждёт её не дольше UPDATE_CHECK_TIMEOUT_MS.
  // Дальше — раз в 4 часа (найденная версия так же обязательна).
  updateGate = true
  if (!process.argv.includes('--hidden')) {
    sendUpdateState({ status: 'checking' })
    openUpdateWindow()
  }
  updateGateTimer = setTimeout(releaseUpdateGate, UPDATE_CHECK_TIMEOUT_MS)
  startUpdateCheck()
  setInterval(() => startUpdateCheck(), 4 * 60 * 60_000)
}

/** Идёт проверка при запуске: главное окно не показываем, вместо него окно обновления */
const isGateActive = () => updateGate

/** Пункт трея «Проверить обновления» */
function checkFromTray() {
  if (updatePhase === 'idle') startUpdateCheck({ manual: true })
  else openUpdateWindow() // обновление уже идёт — показываем его
}

/** IPC окна обновления */
function registerIpc(ipcMain) {
  // IPC окна обновления: только состояние и повтор после ошибки — отложить/отменить нельзя
  ipcMain.handle('update:get-state', () => lastUpdateState)
  ipcMain.handle('update:retry', () => {
    if (lastUpdateState.status === 'error') retryUpdate()
    return lastUpdateState
  })
}

module.exports = {
  init,
  registerIpc,
  buildFlavor,
  initAutoUpdates,
  maybeInstallUpdate,
  openUpdateWindow,
  isGateActive,
  checkFromTray,
}
