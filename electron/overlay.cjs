// overlay.cjs — игровой оверлей лаунчера (как в Steam): окно поверх игры, горячие клавиши,
// игровые и обычные уведомления (тосты), скриншоты. Вынесено из main.js без изменения поведения.
//
// IPC регистрируется в registerIpc(), а не при загрузке модуля: main.js импортирует модули
// раньше, чем оборачивает ipcMain.handle/on проверкой отправителя (trustedSender).
// Полноэкранная затемнённая подложка поверх игры с панелями (друзья и чаты, игра,
// заметки, скриншоты) и игровые уведомления в углу экрана. Горячие клавиши
// регистрируются только на время игры: вне игры Shift+Tab/F12 у других программ не
// отбираются. Ограничение: окно поверх игры видно в оконном и «полноэкранном оконном»
// режимах; в эксклюзивном полноэкранном DirectX нужен перехват рендера (как у Steam).
const { app, BrowserWindow, globalShortcut, screen, desktopCapturer, nativeImage, shell } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const { gameDisplayName } = require('./installer.cjs')
const keyHook = require('./keyHook.cjs')
const sysMonitor = require('./sysMonitor.cjs')

const cfg = {
  getMainWindow: () => null, // главное окно лаунчера (клик по уведомлению, переход из оверлея)
}

/** Вызвать из main.js до первой игры: откуда брать главное окно */
function init(options) {
  Object.assign(cfg, options)
}

let overlayWindow = null

const OVERLAY_HOTKEYS = ['Shift+Tab', 'CommandOrControl+Shift+Space', 'Alt+`', 'F10']
const SCREENSHOT_HOTKEYS = ['F12', 'CommandOrControl+F12', 'off']
// hud — счётчик системы в углу во время игры (Pro-оверлей; включается из Pro-оверлея)
const OVERLAY_DEFAULTS = { enabled: true, hotkey: 'Shift+Tab', screenshotHotkey: 'F12', notifications: true, hud: false }
const HUD_W = 210, HUD_H = 96
const TOAST_W = 400, TOAST_H = 460
let overlayPrefs = null
let currentGame = null // { id, name, catalogId, startedAt, playtimeMs }
let overlayToastWindow = null
const boundOverlayKeys = { overlay: null, screenshot: null }

const overlayPrefsFile = () => path.join(app.getPath('userData'), 'overlay-settings.json')

function loadOverlayPrefs() {
  if (overlayPrefs) return overlayPrefs
  let saved = {}
  try { saved = JSON.parse(fs.readFileSync(overlayPrefsFile(), 'utf8')) || {} } catch { /* первый запуск */ }
  overlayPrefs = { ...OVERLAY_DEFAULTS, ...saved }
  if (!OVERLAY_HOTKEYS.includes(overlayPrefs.hotkey)) overlayPrefs.hotkey = OVERLAY_DEFAULTS.hotkey
  if (!SCREENSHOT_HOTKEYS.includes(overlayPrefs.screenshotHotkey)) overlayPrefs.screenshotHotkey = OVERLAY_DEFAULTS.screenshotHotkey
  return overlayPrefs
}

function saveOverlayPrefs(patch) {
  const next = { ...loadOverlayPrefs() }
  if (typeof patch?.enabled === 'boolean') next.enabled = patch.enabled
  if (typeof patch?.notifications === 'boolean') next.notifications = patch.notifications
  if (typeof patch?.hud === 'boolean') next.hud = patch.hud
  if (OVERLAY_HOTKEYS.includes(patch?.hotkey)) next.hotkey = patch.hotkey
  if (SCREENSHOT_HOTKEYS.includes(patch?.screenshotHotkey)) next.screenshotHotkey = patch.screenshotHotkey
  overlayPrefs = next
  try { fs.writeFileSync(overlayPrefsFile(), JSON.stringify(next), 'utf8') } catch (e) { console.error('[Overlay] save prefs:', e) }
  syncOverlayHotkeys()
  syncHud()
  sendOverlayState()
  return next
}

const hotkeyLabel = (accel) => String(accel || '').replace('CommandOrControl', 'Ctrl')

// Экран игры — тот, где курсор (игра обычно на нём), иначе основной
function gameDisplay() {
  try { return screen.getDisplayNearestPoint(screen.getCursorScreenPoint()) } catch { return screen.getPrimaryDisplay() }
}

// Слоты, клавиша которых слушается через общий хук (keyHook.cjs), а не через globalShortcut
const hookedSlots = new Set()

// Windows не даёт зарегистрировать F12 как горячую клавишу — она зарезервирована под отладчик
// (RegisterHotKey отказывает, globalShortcut.register возвращает false), а F12 — наша клавиша
// скриншота по умолчанию. Одиночную F-клавишу без модификаторов в этом случае слушаем через хук.
// Хук работает только во время игры и реагирует только на эту клавишу.
function hookSingleKey(slot, accel, handler) {
  if (!/^F\d{1,2}$/.test(accel)) return false
  const code = keyHook.keys()?.[accel]
  if (code == null) return false
  let held = false // автоповтор при удержании — один скриншот
  return keyHook.acquire(`overlay-${slot}`, {
    keydown: (e) => {
      if (e.keycode !== code || held || e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return
      held = true
      handler()
    },
    keyup: (e) => { if (e.keycode === code) held = false },
  })
}

function bindHotkey(slot, accel, handler) {
  if (boundOverlayKeys[slot] === accel) return
  if (boundOverlayKeys[slot]) {
    if (hookedSlots.delete(slot)) keyHook.release(`overlay-${slot}`)
    else { try { globalShortcut.unregister(boundOverlayKeys[slot]) } catch { /* ignore */ } }
  }
  boundOverlayKeys[slot] = null
  if (!accel) return
  try {
    if (globalShortcut.register(accel, handler)) { boundOverlayKeys[slot] = accel; return }
  } catch (e) { console.error('[Overlay] hotkey:', e) }
  if (hookSingleKey(slot, accel, handler)) {
    boundOverlayKeys[slot] = accel
    hookedSlots.add(slot)
    return
  }
  console.error('[Overlay] hotkey busy:', accel)
}

function syncOverlayHotkeys() {
  const prefs = loadOverlayPrefs()
  const inGame = !!currentGame && prefs.enabled
  bindHotkey('overlay', inGame ? prefs.hotkey : null, () => toggleGameOverlay())
  const shot = prefs.screenshotHotkey !== 'off' ? prefs.screenshotHotkey : null
  bindHotkey('screenshot', inGame ? shot : null, () => {
    void captureGameScreenshot().then((r) => {
      if (r?.ok && !(overlayWindow && !overlayWindow.isDestroyed() && overlayWindow.isVisible())) {
        showGameToast({ kind: 'screenshot', title: 'Скриншот сохранён', body: r.file, thumb: r.thumb })
      }
    })
  })
}

function overlayState() {
  const prefs = loadOverlayPrefs()
  return {
    game: currentGame,
    prefs,
    hotkeyLabel: hotkeyLabel(prefs.hotkey),
    screenshotLabel: prefs.screenshotHotkey === 'off' ? '' : hotkeyLabel(prefs.screenshotHotkey),
  }
}

function sendOverlayState() {
  const state = overlayState()
  for (const w of [overlayWindow, overlayToastWindow]) {
    if (w && !w.isDestroyed()) w.webContents.send('overlay-state', state)
  }
}

function loadOverlayRoute(win, hash) {
  if (process.env.VITE_DEV_SERVER_URL) win.loadURL(`${process.env.VITE_DEV_SERVER_URL}#${hash}`)
  else win.loadFile(path.join(__dirname, '../dist/index.html'), { hash })
}

function createOverlayWindow() {
  const { bounds } = gameDisplay()
  overlayWindow = new BrowserWindow({
    ...bounds, frame: false, transparent: true, resizable: false, movable: false,
    minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true,
    show: false, hasShadow: false, backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false },
  })
  loadOverlayRoute(overlayWindow, '/overlay')
  overlayWindow.setAlwaysOnTop(true, 'screen-saver')
  overlayWindow.webContents.on('did-finish-load', sendOverlayState)
  overlayWindow.on('closed', () => { overlayWindow = null })
}

// Полноэкранные игры без рамки (Terraria и др.) через 1–3 с после показа нашего окна снова
// поднимают себя наверх, и оверлей с уведомлениями уходят под игру, хотя флаг «поверх всех»
// у них остаётся. Пока идёт игра и какое-то из окон видно, раз в секунду возвращаем их наверх.
const KEEP_ON_TOP_MS = 1000
let keepOnTopTimer = null

function raiseWindow(w) {
  if (!w || w.isDestroyed() || !w.isVisible()) return false
  w.setAlwaysOnTop(true, 'screen-saver')
  w.moveTop()
  return true
}

function keepOnTopWhilePlaying() {
  if (!currentGame || keepOnTopTimer) return
  keepOnTopTimer = setInterval(() => {
    // оба окна — без раннего выхода: поднять нужно каждое видимое
    const raised = [overlayWindow, guideWindow, overlayToastWindow, hudWindow].map(raiseWindow).some(Boolean)
    if (!raised || !currentGame) {
      clearInterval(keepOnTopTimer)
      keepOnTopTimer = null
    }
  }, KEEP_ON_TOP_MS)
}

function showGameOverlay() {
  if (!overlayWindow || overlayWindow.isDestroyed()) createOverlayWindow()
  overlayWindow.setBounds(gameDisplay().bounds)
  const reveal = () => {
    if (!overlayWindow || overlayWindow.isDestroyed()) return
    sendOverlayState()
    overlayWindow.show()
    overlayWindow.focus()
    raiseWindow(overlayWindow)
    keepOnTopWhilePlaying()
    overlayWindow.webContents.send('overlay-open')
    // открытый гайд возвращается вместе с оверлеем
    if (guideWindow && !guideWindow.isDestroyed()) { guideWindow.showInactive(); raiseWindow(guideWindow) }
  }
  if (overlayWindow.webContents.isLoading()) overlayWindow.webContents.once('did-finish-load', reveal)
  else reveal()
}

function hideGameOverlay() {
  if (overlayWindow && !overlayWindow.isDestroyed() && overlayWindow.isVisible()) overlayWindow.hide()
  if (guideWindow && !guideWindow.isDestroyed() && guideWindow.isVisible()) guideWindow.hide()
}

function toggleGameOverlay() {
  if (overlayWindow && !overlayWindow.isDestroyed() && overlayWindow.isVisible()) { hideGameOverlay(); return false }
  showGameOverlay()
  return true
}

// Тосты: не забирают фокус у игры и пропускают клики насквозь; окно показывается,
// только пока есть уведомления (постоянное окно поверх игры мешало бы ей).
function ensureToastWindow() {
  if (overlayToastWindow && !overlayToastWindow.isDestroyed()) return overlayToastWindow
  overlayToastWindow = new BrowserWindow({
    width: TOAST_W, height: TOAST_H, frame: false, transparent: true, resizable: false, movable: false,
    focusable: false, skipTaskbar: true, show: false, hasShadow: false, backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false },
  })
  overlayToastWindow.setAlwaysOnTop(true, 'screen-saver')
  // клики проходят насквозь; forward — чтобы окно видело наведение на карточку (тогда ловим клики)
  overlayToastWindow.setIgnoreMouseEvents(true, { forward: true })
  loadOverlayRoute(overlayToastWindow, '/overlay-toasts')
  overlayToastWindow.webContents.on('did-finish-load', sendOverlayState)
  overlayToastWindow.on('closed', () => { overlayToastWindow = null })
  return overlayToastWindow
}

/** Игровое уведомление. false — игра не запущена или уведомления в игре выключены. */
function showGameToast(toast) {
  if (!currentGame || !loadOverlayPrefs().notifications) return false
  const { bounds } = gameDisplay()
  deliverToast({ x: bounds.x + bounds.width - TOAST_W - 24, y: bounds.y + bounds.height - TOAST_H - 24 }, toast)
  return true
}

/** Уведомление лаунчера в правом нижнем углу (над панелью задач); в игре — в игровом оверлее */
function showLauncherToast(toast) {
  if (currentGame) return showGameToast(toast)
  let area
  try { area = screen.getPrimaryDisplay().workArea } catch { return false }
  deliverToast({ x: area.x + area.width - TOAST_W - 12, y: area.y + area.height - TOAST_H - 12 }, toast)
  return true
}

function deliverToast(pos, toast) {
  clearTimeout(toastIdleTimer)
  const w = ensureToastWindow()
  w.setBounds({ ...pos, width: TOAST_W, height: TOAST_H })
  const deliver = () => {
    if (!overlayToastWindow || overlayToastWindow.isDestroyed()) return
    overlayToastWindow.webContents.send('overlay-toast', { id: Date.now() + Math.random(), ...toast })
    if (!overlayToastWindow.isVisible()) overlayToastWindow.showInactive()
    raiseWindow(overlayToastWindow)
    keepOnTopWhilePlaying()
  }
  if (w.webContents.isLoading()) w.webContents.once('did-finish-load', deliver)
  else deliver()
}

function screenshotsRoot() { return path.join(app.getPath('pictures'), 'Lustre') }
function screenshotsDir(gameName) {
  const safe = String(gameName || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim().slice(0, 80)
  return safe ? path.join(screenshotsRoot(), safe) : screenshotsRoot()
}

async function captureGameScreenshot() {
  const display = gameDisplay()
  const wasVisible = !!(overlayWindow && !overlayWindow.isDestroyed() && overlayWindow.isVisible())
  if (wasVisible) overlayWindow.hide()
  await new Promise((r) => setTimeout(r, 250)) // кадр без оверлея
  try {
    const scale = display.scaleFactor || 1
    const size = { width: Math.round(display.size.width * scale), height: Math.round(display.size.height * scale) }
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size })
    const src = sources.find((s) => String(s.display_id) === String(display.id)) || sources[0]
    if (!src || src.thumbnail.isEmpty()) return { error: 'Не удалось снять экран' }
    const dir = screenshotsDir(currentGame?.name)
    fs.mkdirSync(dir, { recursive: true })
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
    const file = path.join(dir, `${stamp}.png`)
    fs.writeFileSync(file, src.thumbnail.toPNG())
    return { ok: true, file, thumb: src.thumbnail.resize({ width: 320 }).toDataURL() }
  } catch (e) {
    console.error('[Overlay] screenshot:', e)
    return { error: 'Не удалось сохранить скриншот' }
  } finally {
    if (wasVisible && overlayWindow && !overlayWindow.isDestroyed()) { overlayWindow.show(); overlayWindow.focus() }
  }
}

function listGameScreenshots(limit = 12) {
  const dir = screenshotsDir(currentGame?.name)
  try {
    return fs.readdirSync(dir)
      .filter((f) => /\.png$/i.test(f))
      .map((f) => ({ f, at: fs.statSync(path.join(dir, f)).mtimeMs }))
      .sort((a, b) => b.at - a.at)
      .slice(0, limit)
      .map(({ f, at }) => {
        const file = path.join(dir, f)
        let thumb = ''
        try { thumb = nativeImage.createFromPath(file).resize({ width: 320 }).toDataURL() } catch { /* битый файл */ }
        return { name: f, file, at, thumb }
      })
  } catch { return [] }
}

// Путь из рендерера открываем, только если он внутри папки скриншотов Lustre
function insideScreenshots(p) {
  const root = path.normalize(screenshotsRoot()).toLowerCase() + path.sep
  return typeof p === 'string' && path.normalize(p).toLowerCase().startsWith(root)
}

function onGameStarted(entry) {
  currentGame = { id: entry.id, name: gameDisplayName(entry), catalogId: entry.catalogId || 0, startedAt: Date.now(), playtimeMs: entry.playtimeMs || 0 }
  syncOverlayHotkeys()
  const prefs = loadOverlayPrefs()
  if (!prefs.enabled) return
  // Окно оверлея готовим заранее — горячая клавиша открывает его сразу, без загрузки
  if (!overlayWindow || overlayWindow.isDestroyed()) createOverlayWindow()
  sendOverlayState()
  syncHud()
  setTimeout(() => {
    if (currentGame?.id === entry.id) {
      showGameToast({ kind: 'hint', title: currentGame.name, body: `${hotkeyLabel(prefs.hotkey)} — оверлей Lustre` })
    }
  }, 5000)
}

function onGameExited(entry) {
  if (!currentGame || currentGame.id !== entry.id) return
  currentGame = null
  syncOverlayHotkeys()
  hideGameOverlay()
  closeGuide()
  syncHud()
  if (overlayToastWindow && !overlayToastWindow.isDestroyed()) { overlayToastWindow.hide(); scheduleToastWindowClose() }
  sendOverlayState()
  // окно оверлея нужно только во время игры: через минуту после выхода освобождаем память
  setTimeout(() => {
    if (currentGame || !overlayWindow || overlayWindow.isDestroyed() || overlayWindow.isVisible()) return
    overlayWindow.destroy()
    overlayWindow = null
  }, 60_000)
}

// Скрытое окно уведомлений держало ~200 МБ памяти до выхода из лаунчера: уведомлений нет
// и игра не идёт — через минуту закрываем его (следующее уведомление создаст окно заново)
let toastIdleTimer = null
function scheduleToastWindowClose() {
  clearTimeout(toastIdleTimer)
  toastIdleTimer = setTimeout(() => {
    if (currentGame || !overlayToastWindow || overlayToastWindow.isDestroyed() || overlayToastWindow.isVisible()) return
    overlayToastWindow.destroy()
    overlayToastWindow = null
  }, 60_000)
}

// ---------- Pro-оверлей: счётчик системы в углу ----------

let hudWindow = null
let hudTimer = null

// Окно-счётчик: прозрачное, клики насквозь, без фокуса — игре не мешает
function syncHud() {
  const prefs = loadOverlayPrefs()
  const want = !!currentGame && prefs.enabled && prefs.hud
  if (!want) {
    clearInterval(hudTimer)
    hudTimer = null
    if (hudWindow && !hudWindow.isDestroyed()) hudWindow.destroy()
    hudWindow = null
    return
  }
  if (hudWindow && !hudWindow.isDestroyed()) return
  const { bounds } = gameDisplay()
  hudWindow = new BrowserWindow({
    x: bounds.x + bounds.width - HUD_W - 16, y: bounds.y + 16, width: HUD_W, height: HUD_H,
    frame: false, transparent: true, resizable: false, movable: false, focusable: false,
    skipTaskbar: true, show: false, hasShadow: false, backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false },
  })
  hudWindow.setAlwaysOnTop(true, 'screen-saver')
  hudWindow.setIgnoreMouseEvents(true)
  loadOverlayRoute(hudWindow, '/overlay-hud')
  hudWindow.webContents.once('did-finish-load', () => {
    if (!hudWindow || hudWindow.isDestroyed()) return
    hudWindow.showInactive()
    keepOnTopWhilePlaying()
  })
  hudWindow.on('closed', () => { hudWindow = null })
  sysMonitor.sample() // первый замер CPU — точка отсчёта
  hudTimer = setInterval(() => {
    if (!hudWindow || hudWindow.isDestroyed()) { clearInterval(hudTimer); hudTimer = null; return }
    hudWindow.webContents.send('overlay-sys', sysMonitor.sample())
  }, 2000)
}

// ---------- Pro-оверлей: браузер для гайдов ----------
// Отдельное окно без доступа к лаунчеру (без preload, sandbox): сторонний сайт не получает API
// Electron. Лежит поверх оверлея в области, которую указал оверлей; скрывается вместе с ним.

let guideWindow = null

function safeWebUrl(raw) {
  try {
    const u = new URL(String(raw))
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null
  } catch { return null }
}

function guideBounds(rect) {
  const ob = overlayWindow && !overlayWindow.isDestroyed() ? overlayWindow.getBounds() : gameDisplay().bounds
  const r = rect || {}
  const n = (v, d) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : d)
  return {
    x: ob.x + n(r.x, Math.round(ob.width * 0.3)),
    y: ob.y + n(r.y, 80),
    width: Math.max(320, n(r.width, Math.round(ob.width * 0.45))),
    height: Math.max(240, n(r.height, ob.height - 160)),
  }
}

function sendGuideState() {
  if (!overlayWindow || overlayWindow.isDestroyed()) return
  const open = !!(guideWindow && !guideWindow.isDestroyed())
  overlayWindow.webContents.send('overlay-guide-state', {
    open,
    url: open ? guideWindow.webContents.getURL() : '',
    canBack: open ? guideWindow.webContents.navigationHistory.canGoBack() : false,
  })
}

function openGuide(url, rect) {
  const target = safeWebUrl(url)
  if (!target) return { error: 'Некорректная ссылка' }
  if (!guideWindow || guideWindow.isDestroyed()) {
    guideWindow = new BrowserWindow({
      ...guideBounds(rect), frame: false, resizable: false, movable: false, skipTaskbar: true,
      show: false, backgroundColor: '#0b0512',
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, partition: 'persist:lustre-guides' },
    })
    guideWindow.setAlwaysOnTop(true, 'screen-saver')
    // новые окна сайтов открываем здесь же, только http(s)
    guideWindow.webContents.setWindowOpenHandler(({ url: next }) => {
      const ok = safeWebUrl(next)
      if (ok && guideWindow && !guideWindow.isDestroyed()) void guideWindow.loadURL(ok)
      return { action: 'deny' }
    })
    guideWindow.webContents.on('will-navigate', (e, next) => { if (!safeWebUrl(next)) e.preventDefault() })
    guideWindow.webContents.on('did-navigate', sendGuideState)
    guideWindow.webContents.on('did-navigate-in-page', sendGuideState)
    guideWindow.on('closed', () => { guideWindow = null; sendGuideState() })
  } else {
    guideWindow.setBounds(guideBounds(rect))
  }
  void guideWindow.loadURL(target)
  if (overlayWindow && !overlayWindow.isDestroyed() && overlayWindow.isVisible()) {
    guideWindow.show()
    raiseWindow(guideWindow)
  }
  return { ok: true }
}

function closeGuide() {
  if (guideWindow && !guideWindow.isDestroyed()) guideWindow.destroy()
  guideWindow = null
}

/** IPC оверлея и уведомлений */
function registerIpc(ipcMain) {
  // Pro-оверлей: монитор системы, счётчик в углу, гайды, скриншоты для чата, таймер
  ipcMain.handle('overlay-sys-stats', () => sysMonitor.sample())
  ipcMain.handle('overlay-guide-open', (_e, url, rect) => openGuide(url, rect))
  ipcMain.on('overlay-guide-bounds', (_e, rect) => { if (guideWindow && !guideWindow.isDestroyed()) guideWindow.setBounds(guideBounds(rect)) })
  ipcMain.on('overlay-guide-back', () => {
    if (guideWindow && !guideWindow.isDestroyed() && guideWindow.webContents.navigationHistory.canGoBack()) guideWindow.webContents.navigationHistory.goBack()
  })
  ipcMain.on('overlay-guide-close', () => { closeGuide(); sendGuideState() })
  ipcMain.handle('overlay-read-screenshot', (_e, p) => {
    if (!insideScreenshots(p) || !/\.png$/i.test(p)) return null
    try { return { name: path.basename(p), data: fs.readFileSync(p) } } catch { return null }
  })
  ipcMain.handle('overlay-list-all-screenshots', () => listGameScreenshots(60))
  ipcMain.on('overlay-timer-done', (_e, title) => {
    showGameToast({ kind: 'notify', title: 'Таймер', body: String(title || 'Время вышло').slice(0, 120) })
  })

  ipcMain.handle('toggle-game-overlay', () => toggleGameOverlay())
  ipcMain.on('hide-game-overlay', () => hideGameOverlay())
  ipcMain.handle('overlay-get-state', () => overlayState())
  ipcMain.handle('overlay-set-prefs', (_e, patch) => saveOverlayPrefs(patch))
  ipcMain.handle('overlay-screenshot', () => captureGameScreenshot())
  ipcMain.handle('overlay-list-screenshots', () => listGameScreenshots())
  ipcMain.on('overlay-open-screenshot', (_e, p) => { if (insideScreenshots(p)) void shell.openPath(p) })
  ipcMain.on('overlay-open-screenshots-folder', () => {
    const dir = screenshotsDir(currentGame?.name)
    try { fs.mkdirSync(dir, { recursive: true }) } catch { /* ignore */ }
    void shell.openPath(dir)
  })
  ipcMain.on('overlay-toasts-empty', () => {
    if (overlayToastWindow && !overlayToastWindow.isDestroyed()) {
      overlayToastWindow.setIgnoreMouseEvents(true, { forward: true })
      overlayToastWindow.hide()
      scheduleToastWindowClose()
    }
  })
  // Курсор над карточкой уведомления: на рабочем столе ловим клики, в игре — всегда насквозь
  ipcMain.on('overlay-toasts-hover', (_e, hover) => {
    if (!overlayToastWindow || overlayToastWindow.isDestroyed()) return
    overlayToastWindow.setIgnoreMouseEvents(!(hover && !currentGame), { forward: true })
  })
  // Клик по уведомлению на рабочем столе — открыть лаунчер на нужном разделе
  ipcMain.on('overlay-toast-click', (_e, payload) => {
    const mainWindow = cfg.getMainWindow()
    if (currentGame || !mainWindow || mainWindow.isDestroyed()) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
    mainWindow.webContents.send('notify-click', payload ?? null)
  })
  // Открыть раздел лаунчера из оверлея (страница игры, друзья…)
  ipcMain.on('overlay-open-in-launcher', (_e, route) => {
    if (typeof route !== 'string' || !/^\/[a-z0-9/_-]*(\?install=1)?$/i.test(route)) return
    hideGameOverlay()
    const mainWindow = cfg.getMainWindow()
    if (!mainWindow || mainWindow.isDestroyed()) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
    mainWindow.webContents.send('navigate', route)
  })
}

module.exports = {
  init,
  registerIpc,
  onGameStarted,
  onGameExited,
  showGameToast,
  showLauncherToast,
  toggleGameOverlay,
}
