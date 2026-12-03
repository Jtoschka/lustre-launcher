// windows.cjs — окна лаунчера и трей: главное окно, настройки, друзья, сообщения, OAuth (запасной
// путь), «Кто играет?», IPC управления окнами. Вынесено из main.js без изменения поведения.
//
// Само главное окно хранится в main.js (на него ссылаются загрузки, установка, звонки):
// модуль получает и обновляет его через getMainWindow/setMainWindow.
// IPC регистрируется в registerIpc(), а не при загрузке модуля: main.js импортирует модули
// раньше, чем оборачивает ipcMain.handle/on проверкой отправителя (trustedSender).
const { app, BrowserWindow, Tray, Menu, nativeImage, shell } = require('electron')
const path = require('node:path')
const updater = require('./updater.cjs')
const overlay = require('./overlay.cjs')

const cfg = {
  getMainWindow: () => null,
  setMainWindow: () => {},
  appIcon: '',
  externalContents: new WeakSet(), // окна чужих сайтов (OAuth): без проверки навигации лаунчера
  isQuitting: () => false,
  quit: () => app.quit(),          // полный выход (трей, кнопка «Выход»)
  onMainShown: () => {},           // главное окно показано/развёрнуто — обновить загрузки сразу
}

/** Вызвать из main.js до регистрации IPC */
function init(options) {
  Object.assign(cfg, options)
}

const getMain = () => cfg.getMainWindow()
let friendsWindow = null, settingsWindow = null, accountPickerWindow = null, chatWindow = null, oauthWindow = null, tray = null

let pendingRoute = null

// Открыть маршрут в главном окне (из трея, других окон и deep-link)
function navigateInMain(route) {
  if (!route || typeof route !== 'string') return
  if (getMain() && !getMain().isDestroyed()) {
    getMain().show()
    getMain().focus()
    if (getMain().webContents.isLoading()) {
      getMain().webContents.once('did-finish-load', () => getMain().webContents.send('navigate', route))
    } else {
      getMain().webContents.send('navigate', route)
    }
    return
  }
  pendingRoute = route
  createWindow()
  getMain()?.webContents.once('did-finish-load', () => {
    if (pendingRoute && getMain() && !getMain().isDestroyed()) {
      getMain().webContents.send('navigate', pendingRoute)
      pendingRoute = null
    }
  })
}

// --- TRAY ---
function buildTrayMenu(games = []) {
  tray.setContextMenu(Menu.buildFromTemplate([
    ...games.slice(0, 5).map(g => ({ label: g.title, click: () => { if (getMain()) { getMain().show(); getMain().focus(); getMain().webContents.send('navigate', `/games/${g.id}`) } } })),
    { type: 'separator' },
    { label: 'Магазин', click: () => { if (getMain()) { getMain().show(); getMain().focus(); getMain().webContents.send('navigate', '/store') } } },
    { label: 'Библиотека', click: () => { if (getMain()) { getMain().show(); getMain().focus(); getMain().webContents.send('navigate', '/library') } } },
    { label: 'Сообщество', click: () => { if (getMain()) { getMain().show(); getMain().focus(); getMain().webContents.send('navigate', '/community') } } },
    { type: 'separator' },
    { label: 'Друзья', click: () => { if (getMain()) { getMain().show(); getMain().focus(); getMain().webContents.send('navigate', '/friends') } } },
    { label: 'Игровой оверлей', click: () => overlay.toggleGameOverlay() },
    { label: 'Настройки', click: () => { if (getMain()) { getMain().show(); getMain().focus(); getMain().webContents.send('navigate', '/settings') } } },
    { label: 'Проверить обновления', click: () => updater.checkFromTray() },
    { type: 'separator' },
    { label: 'Выход из LustreHub', click: () => { cfg.quit() } }
  ]))
}

function createTray() {
  let icon; try {
    icon = nativeImage.createFromPath(path.join(__dirname, '../build/tray.png'))
    if (icon.isEmpty()) icon = nativeImage.createFromPath(path.join(__dirname, '../build/icon.png'))
    if (icon.isEmpty()) throw 0
    icon = icon.resize({ width: 16, height: 16 })
  } catch { icon = nativeImage.createEmpty() }
  tray = new Tray(icon); tray.setToolTip('LustreHub'); buildTrayMenu()
  tray.on('double-click', () => { if (getMain()) { getMain().show(); getMain().focus() } })
}

// --- WINDOWS ---
function createWindow() {
  const startHidden = process.argv.includes('--hidden')
  const mainWindow = new BrowserWindow({ width: 1280, height: 800, minWidth: 720, minHeight: 520, frame: false, titleBarStyle: 'hidden', resizable: true, thickFrame: true, maximizable: true, backgroundColor: '#050407', icon: cfg.appIcon, show: !startHidden && !updater.isGateActive(), webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false } })
  cfg.setMainWindow(mainWindow)
  if (process.env.VITE_DEV_SERVER_URL) { mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL); mainWindow.webContents.openDevTools({ mode: 'detach' }) }
  else mainWindow.loadFile(path.join(__dirname, '../dist/index.html'))
  mainWindow.on('close', (e) => { if (!cfg.isQuitting()) { e.preventDefault(); mainWindow.hide() } })
  // Пока при запуске идёт проверка или обязательное обновление — вместо лаунчера окно обновления
  // (трей, повторный запуск, deep link — все пути открытия проходят через show)
  mainWindow.on('show', () => {
    if (!updater.isGateActive()) return
    mainWindow.hide()
    updater.openUpdateWindow()
  })
  // из трея или свёрнутого окна — список загрузок обновляется сразу (в фоне опрос реже)
  mainWindow.on('show', () => cfg.onMainShown())
  mainWindow.on('restore', () => cfg.onMainShown())
  mainWindow.on('closed', () => { if (cfg.getMainWindow() === mainWindow) cfg.setMainWindow(null) })
}

// --- Окно чата ---
function openChatWindow(targetUserId) {
  if (chatWindow) {
    chatWindow.focus()
    if (targetUserId) chatWindow.webContents.send('chat-window-target', targetUserId)
    return
  }
  chatWindow = new BrowserWindow({
    // Окно сообщений в стиле Telegram Desktop: список чатов + лента (+ панель группы)
    width: 1100, height: 720, minWidth: 760, minHeight: 520,
    frame: false, backgroundColor: '#050407', show: false,
    icon: cfg.appIcon,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false },
  })
  const hash = targetUserId ? `/chat-window?user=${targetUserId}` : '/chat-window'
  if (process.env.VITE_DEV_SERVER_URL) chatWindow.loadURL(`${process.env.VITE_DEV_SERVER_URL}#${hash}`)
  else chatWindow.loadFile(path.join(__dirname, '../dist/index.html'), { hash })
  chatWindow.once('ready-to-show', () => chatWindow.show())
  chatWindow.on('closed', () => { chatWindow = null })
}

// --- Окно «Кто играет?» (выбор аккаунта как в Steam) ---
function openAccountPicker(hideMain = false) {
  if (hideMain && getMain() && !getMain().isDestroyed()) getMain().hide()
  if (accountPickerWindow) { accountPickerWindow.show(); accountPickerWindow.focus(); return }
  accountPickerWindow = new BrowserWindow({
    width: 560, height: 440, frame: false, resizable: false, minimizable: false,
    maximizable: false, fullscreenable: false, show: false, backgroundColor: '#0b0812',
    icon: cfg.appIcon,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false },
  })
  if (process.env.VITE_DEV_SERVER_URL) accountPickerWindow.loadURL(`${process.env.VITE_DEV_SERVER_URL}#/account-picker`)
  else accountPickerWindow.loadFile(path.join(__dirname, '../dist/index.html'), { hash: '/account-picker' })
  accountPickerWindow.once('ready-to-show', () => accountPickerWindow.show())
  accountPickerWindow.on('closed', () => {
    accountPickerWindow = null
    // Если главное окно было скрыто и пикер закрыли без выбора — возвращаем его
    if (getMain() && !getMain().isDestroyed() && !getMain().isVisible()) getMain().show()
  })
}

/** IPC окон: настройки, друзья, сообщения, OAuth, звонки из других окон, масштаб, «Кто играет?» */
function registerIpc(ipcMain) {
  // «Назад» в настройках: отдельное окно закрываем; false — настройки открыты в главном окне (трей)
  ipcMain.handle('close-settings-window', (e) => {
    const w = BrowserWindow.fromWebContents(e.sender)
    if (!w || w !== settingsWindow) return false
    w.close()
    return true
  })

  ipcMain.on('open-settings-window', () => {
    if (settingsWindow) { settingsWindow.focus(); return }
    settingsWindow = new BrowserWindow({ width: 900, height: 650, minWidth: 750, minHeight: 550, frame: false, titleBarStyle: 'hidden', title: 'Настройки', backgroundColor: '#050407', icon: cfg.appIcon, webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false } })
    if (process.env.VITE_DEV_SERVER_URL) settingsWindow.loadURL(`${process.env.VITE_DEV_SERVER_URL}#/settings`)
    else settingsWindow.loadFile(path.join(__dirname, '../dist/index.html'), { hash: '/settings' })
    settingsWindow.on('closed', () => { settingsWindow = null })
  })

  // Открыть маршрут в главном окне (из окон настроек/друзей и т.п.)
  ipcMain.on('open-in-main', (_e, route) => navigateInMain(route))

  ipcMain.on('window-minimize', () => BrowserWindow.getFocusedWindow()?.minimize())

  ipcMain.on('window-maximize', () => { const w = BrowserWindow.getFocusedWindow(); if (w?.isMaximized()) w.unmaximize(); else w?.maximize() })

  ipcMain.on('window-close', () => { const w = BrowserWindow.getFocusedWindow(); if (w === getMain()) w.hide(); else w?.close() })

  // Полное завершение лаунчера (кнопка «Выход»): закрываем всё, трей не держит процесс
  ipcMain.on('quit-app', () => { cfg.quit() })

  ipcMain.handle('toggle-overlay', () => { const w = BrowserWindow.getFocusedWindow()||getMain(); if(!w)return false; const on=w.isAlwaysOnTop(); if(on){w.setAlwaysOnTop(false);w.setOpacity(1);w.setSize(1280,800);w.center()}else{w.setAlwaysOnTop(true,'screen-saver');w.setOpacity(0.92);w.setSize(400,600);w.setPosition(20,20)}; return !on })

  ipcMain.handle('set-always-on-top', (e, f) => { const w=BrowserWindow.fromWebContents(e.sender); if(w)w.setAlwaysOnTop(f,'screen-saver') })

  ipcMain.on('open-friends-window', () => {
    if (friendsWindow) {
      if (friendsWindow.isMinimized()) friendsWindow.restore() // свёрнутое окно иначе так и осталось бы в панели задач
      friendsWindow.focus()
      return
    }
    friendsWindow = new BrowserWindow({ width: 350, height: 700, minWidth: 300, frame: false, titleBarStyle: 'hidden', title: 'Друзья и чат', backgroundColor: '#050407', icon: cfg.appIcon, webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false } })
    if (process.env.VITE_DEV_SERVER_URL) friendsWindow.loadURL(`${process.env.VITE_DEV_SERVER_URL}#/friends-window`)
    else friendsWindow.loadFile(path.join(__dirname, '../dist/index.html'), { hash: '/friends-window' })
    friendsWindow.on('closed', () => { friendsWindow = null })
  })

  ipcMain.on('open-chat-window', (e, targetUserId) => openChatWindow(targetUserId))

  // --- Групповые чаты теперь внутри окна сообщений (/chat-window) ---
  // --- OAuth: основной путь — системный браузер (polling), fallback — окно Electron ---
  ipcMain.handle('open-external', async (_e, url) => {
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return false
    try {
      await shell.openExternal(url)
      return true
    } catch (e) {
      console.error('[Main] openExternal error:', e)
      return false
    }
  })

  // --- OAuth в отдельном окне (аварийный fallback) ---
  ipcMain.on('oauth-open', (e, payload) => {
    const url = payload?.url
    const returnUrl = payload?.returnUrl || ''
    if (!url) return
    const opener = BrowserWindow.fromWebContents(e.sender) || getMain()
    if (oauthWindow && !oauthWindow.isDestroyed()) { oauthWindow.focus(); return }

    oauthWindow = new BrowserWindow({
      width: 520, height: 720, autoHideMenuBar: true, backgroundColor: '#0b0b0f', icon: cfg.appIcon,
      webPreferences: { contextIsolation: true, nodeIntegration: false },
    })

    const finish = () => {
      try {
        if (oauthWindow && !oauthWindow.isDestroyed()) oauthWindow.close()
        opener?.webContents.send('oauth-done')
      } catch { /* ignore */ }
    }
    const base = (returnUrl || '').split('#')[0]
    const check = (_e, navUrl) => {
      if (base && typeof navUrl === 'string' && navUrl.startsWith(base)) finish()
    }
    cfg.externalContents.add(oauthWindow.webContents)
    oauthWindow.webContents.on('will-redirect', check)
    oauthWindow.webContents.on('did-navigate', check)
    oauthWindow.on('closed', () => { oauthWindow = null })
    oauthWindow.loadURL(url)
  })

  // Групповой звонок из другого окна обрабатывает главное окно
  ipcMain.on('start-group-call', (_e, payload) => {
    if (!getMain() || getMain().isDestroyed()) return
    if (!getMain().isVisible()) getMain().show()
    getMain().focus()
    getMain().webContents.send('start-group-call', payload)
  })

  // Звонок, инициированный из другого окна (например, из окна чата) — обрабатывает главное окно
  ipcMain.on('start-call', (_e, peer) => {
    if (!getMain() || getMain().isDestroyed()) return
    if (!getMain().isVisible()) getMain().show()
    getMain().focus()
    getMain().webContents.send('start-call', peer)
  })

  // Показать главное окно (например, при входящем звонке)
  ipcMain.on('show-main-window', () => {
    if (!getMain() || getMain().isDestroyed()) return
    if (!getMain().isVisible()) getMain().show()
    getMain().focus()
  })

  // Масштаб интерфейса (как зум браузера): корректно учитывает vh/vw, в отличие от CSS zoom
  ipcMain.handle('set-zoom-factor', (e, factor) => {
    const w = BrowserWindow.fromWebContents(e.sender)
    if (!w) return false
    const f = Math.min(1.5, Math.max(0.8, Number(factor) || 1))
    try { w.webContents.setZoomFactor(f) } catch { return false }
    return true
  })

  ipcMain.handle('open-account-picker', (e, hideMain) => openAccountPicker(!!hideMain))

  ipcMain.on('close-account-picker', (e, payload) => {
    if (accountPickerWindow) { accountPickerWindow.close(); accountPickerWindow = null }
    if (!getMain() || getMain().isDestroyed()) return
    if (payload?.action === 'switched') {
      // Авто-вход выполнен в окне пикера (куки уже новые) — показываем и перезагружаем
      getMain().show()
      getMain().focus()
      getMain().webContents.reload()
    } else if (payload?.action === 'switch') {
      // Пароля нет: разлогин и редирект, пока окно скрыто — показываем уже на форме входа
      getMain().webContents.send('force-logout', payload.username || '')
      setTimeout(() => {
        if (getMain() && !getMain().isDestroyed()) { getMain().show(); getMain().focus() }
      }, 500)
    } else {
      getMain().show()
      getMain().focus()
    }
  })
}

module.exports = { init, registerIpc, createWindow, createTray, navigateInMain, openChatWindow, openAccountPicker }
