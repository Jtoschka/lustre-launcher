const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('electron', {
  openFriends: () => ipcRenderer.send('open-friends-window'),
  openSettings: () => ipcRenderer.send('open-settings-window'),
  closeSettingsWindow: () => ipcRenderer.invoke('close-settings-window'),
  minimize: () => ipcRenderer.send('window-minimize'),
  maximize: () => ipcRenderer.send('window-maximize'),
  close: () => ipcRenderer.send('window-close'),
  quitApp: () => ipcRenderer.send('quit-app'),
  toggleOverlay: () => ipcRenderer.invoke('toggle-overlay'),
  setAlwaysOnTop: (flag) => ipcRenderer.invoke('set-always-on-top', flag),
  toggleGameOverlay: () => ipcRenderer.invoke('toggle-game-overlay'),
  hideGameOverlay: () => ipcRenderer.send('hide-game-overlay'),
  // Игровой оверлей: состояние (игра, настройки), скриншоты, тосты
  overlayGetState: () => ipcRenderer.invoke('overlay-get-state'),
  overlaySetPrefs: (patch) => ipcRenderer.invoke('overlay-set-prefs', patch),
  onOverlayState: (callback) => {
    const handler = (_e, state) => callback(state);
    ipcRenderer.on('overlay-state', handler);
    return () => ipcRenderer.removeListener('overlay-state', handler);
  },
  onOverlayOpen: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('overlay-open', handler);
    return () => ipcRenderer.removeListener('overlay-open', handler);
  },
  onOverlayToast: (callback) => {
    const handler = (_e, toast) => callback(toast);
    ipcRenderer.on('overlay-toast', handler);
    return () => ipcRenderer.removeListener('overlay-toast', handler);
  },
  overlayToastsEmpty: () => ipcRenderer.send('overlay-toasts-empty'),
  overlayToastsHover: (hover) => ipcRenderer.send('overlay-toasts-hover', !!hover),
  overlayToastClick: (payload) => ipcRenderer.send('overlay-toast-click', payload ?? null),
  overlayScreenshot: () => ipcRenderer.invoke('overlay-screenshot'),
  overlayListScreenshots: () => ipcRenderer.invoke('overlay-list-screenshots'),
  overlayOpenScreenshot: (file) => ipcRenderer.send('overlay-open-screenshot', file),
  overlayOpenScreenshotsFolder: () => ipcRenderer.send('overlay-open-screenshots-folder'),
  overlayOpenInLauncher: (route) => ipcRenderer.send('overlay-open-in-launcher', route),
  // Pro-оверлей (electron/overlay.cjs, sysMonitor.cjs)
  overlaySysStats: () => ipcRenderer.invoke('overlay-sys-stats'),
  onOverlaySys: (cb) => {
    const handler = (_e, s) => cb(s);
    ipcRenderer.on('overlay-sys', handler);
    return () => ipcRenderer.removeListener('overlay-sys', handler);
  },
  overlayGuideOpen: (url, rect) => ipcRenderer.invoke('overlay-guide-open', url, rect),
  overlayGuideBounds: (rect) => ipcRenderer.send('overlay-guide-bounds', rect),
  overlayGuideBack: () => ipcRenderer.send('overlay-guide-back'),
  overlayGuideClose: () => ipcRenderer.send('overlay-guide-close'),
  onOverlayGuideState: (cb) => {
    const handler = (_e, s) => cb(s);
    ipcRenderer.on('overlay-guide-state', handler);
    return () => ipcRenderer.removeListener('overlay-guide-state', handler);
  },
  overlayReadScreenshot: (file) => ipcRenderer.invoke('overlay-read-screenshot', file),
  overlayListAllScreenshots: () => ipcRenderer.invoke('overlay-list-all-screenshots'),
  overlayTimerDone: (title) => ipcRenderer.send('overlay-timer-done', title),
  openAccountPicker: (hideMain) => ipcRenderer.invoke('open-account-picker', hideMain),
  openChatWindow: (targetUserId) => ipcRenderer.send('open-chat-window', targetUserId),
  oauthOpen: (payload) => ipcRenderer.send('oauth-open', payload),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  onOAuthDone: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('oauth-done', handler);
    return () => ipcRenderer.removeListener('oauth-done', handler);
  },
  startGroupCall: (payload) => ipcRenderer.send('start-group-call', payload),
  onStartGroupCall: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('start-group-call', handler);
    return () => ipcRenderer.removeListener('start-group-call', handler);
  },
  startCall: (peer) => ipcRenderer.send('start-call', peer),
  onStartCall: (callback) => {
    const handler = (_event, peer) => callback(peer);
    ipcRenderer.on('start-call', handler);
    return () => ipcRenderer.removeListener('start-call', handler);
  },
  showMainWindow: () => ipcRenderer.send('show-main-window'),
  onChatTarget: (callback) => {
    const handler = (_event, targetUserId) => callback(targetUserId);
    ipcRenderer.on('chat-window-target', handler);
    return () => ipcRenderer.removeListener('chat-window-target', handler);
  },
  closeAccountPicker: (payload) => ipcRenderer.send('close-account-picker', payload),
  onForceLogout: (callback) => ipcRenderer.on('force-logout', (event, username) => callback(username)),
  onGameState: (callback) => {
    const handler = (_event, state) => callback(state);
    ipcRenderer.on('game-state', handler);
    return () => ipcRenderer.removeListener('game-state', handler);
  },
  // Начисленное время в игре ({ id, catalogId, name, deltaMs }) — окно копит и отправляет на сервер
  onPlaytimeTick: (callback) => {
    const handler = (_event, info) => callback(info);
    ipcRenderer.on('playtime-tick', handler);
    return () => ipcRenderer.removeListener('playtime-tick', handler);
  },
  runningGames: () => ipcRenderer.invoke('running-games'),
  // После установки: в раздаче есть DLC/дополнения, которые лаунчер не ставит сам
  onInstallExtras: (callback) => {
    const handler = (_event, info) => callback(info);
    ipcRenderer.on('install-extras', handler);
    return () => ipcRenderer.removeListener('install-extras', handler);
  },
  openGameExtras: (id) => ipcRenderer.invoke('open-game-extras', id),
  // файл дополнений или инструкция по номеру ({ id, list: 'file' | 'instruction', index })
  openGameExtra: (args) => ipcRenderer.invoke('open-game-extra', args),
  readGameInstruction: (args) => ipcRenderer.invoke('read-game-instruction', args),
  getGameExtras: (id) => ipcRenderer.invoke('get-game-extras', id),
  // Игра, запущенная из лаунчера, закрылась сразу после старта (вероятно, упала)
  onGameQuickExit: (callback) => {
    const handler = (_event, info) => callback(info);
    ipcRenderer.on('game-quick-exit', handler);
    return () => ipcRenderer.removeListener('game-quick-exit', handler);
  },
  // Нативные уведомления Windows (системные тосты)
  showNotification: (opts) => ipcRenderer.invoke('notify-show', opts),
  onNotifyClick: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('notify-click', handler);
    return () => ipcRenderer.removeListener('notify-click', handler);
  },
  // Рация: главный процесс слушает только выбранную клавишу, даже когда фокус у игры
  pttSetKey: (code) => ipcRenderer.invoke('ptt-set-key', code),
  onPtt: (callback) => {
    const handler = (_event, down) => callback(down);
    ipcRenderer.on('ptt', handler);
    return () => ipcRenderer.removeListener('ptt', handler);
  },
  // Защищённое хранилище (системное шифрование): токены доверенных устройств
  secureStore: {
    get: (key) => ipcRenderer.sendSync('secure-store:get', key),
    set: (key, value) => ipcRenderer.sendSync('secure-store:set', key, value),
    remove: (key) => ipcRenderer.sendSync('secure-store:remove', key),
  },
  updateTrayGames: (games) => ipcRenderer.send('update-tray-games', games),
  onNavigate: (callback) => ipcRenderer.on('navigate', (event, route) => callback(route)),
  // Демонстрация экрана: список источников + выбор конкретного
  getDesktopSources: () => ipcRenderer.invoke('desktop-sources'),
  setShareSource: (sourceId) => ipcRenderer.send('set-share-source', sourceId),
  openInMain: (route) => ipcRenderer.send('open-in-main', route),
  setZoomFactor: (factor) => ipcRenderer.invoke('set-zoom-factor', factor),
  getDeviceInfo: () => ipcRenderer.invoke('get-device-info'),
  gpuStatus: () => ipcRenderer.invoke('gpu-status'),
  // Окно обязательного обновления: статус/прогресс и повтор после ошибки
  getUpdateState: () => ipcRenderer.invoke('update:get-state'),
  retryUpdate: () => ipcRenderer.invoke('update:retry'),
  onUpdateState: (callback) => {
    const handler = (_event, state) => callback(state);
    ipcRenderer.on('update-state', handler);
    return () => ipcRenderer.removeListener('update-state', handler);
  },
  // Автозапуск лаунчера вместе с Windows
  loginItemGet: () => ipcRenderer.invoke('login-item:get'),
  loginItemSet: (enabled) => ipcRenderer.invoke('login-item:set', enabled),
  // Torrent
  torrentAdd: (opts) => ipcRenderer.invoke('torrent-add', opts),
  torrentPause: (id) => ipcRenderer.invoke('torrent-pause', id),
  torrentResume: (id) => ipcRenderer.invoke('torrent-resume', id),
  downloadTitles: () => ipcRenderer.invoke('download-titles'),
  torrentRemove: (opts) => ipcRenderer.invoke('torrent-remove', opts),
  torrentList: () => ipcRenderer.invoke('torrent-list'),
  torrentHealth: (magnets) => ipcRenderer.invoke('torrent-health', magnets),
  // Достижения Steam из файлов эмулятора в репаке
  achievements: {
    read: (args) => ipcRenderer.invoke('achievements-read', args),
    bind: (args) => ipcRenderer.invoke('achievements-bind', args),
    prepare: (args) => ipcRenderer.invoke('achievements-prepare', args),
    onUnlocked: (cb) => {
      const h = (_e, data) => cb(data)
      ipcRenderer.on('achievements-unlocked', h)
      return () => ipcRenderer.removeListener('achievements-unlocked', h)
    },
  },
  // Облачные сохранения игр
  cloudSaves: {
    locate: (opts) => ipcRenderer.invoke('cloud-saves-locate', opts),
    pack: (dir) => ipcRenderer.invoke('cloud-saves-pack', dir),
    upload: (args) => ipcRenderer.invoke('cloud-saves-upload', args),
    removeTemp: (file) => ipcRenderer.invoke('cloud-saves-remove-temp', file),
    restore: (args) => ipcRenderer.invoke('cloud-saves-restore', args),
    pickDir: () => ipcRenderer.invoke('cloud-saves-pick-dir'),
    openDir: (dir) => ipcRenderer.invoke('cloud-saves-open-dir', dir),
  },
  // Порт веб-интерфейса qBittorrent (настройки → Хранилище): лаунчер
  // подключается к Web API по этому порту, менять можно отсюда
  qbWebPortGet: () => ipcRenderer.invoke('qb-webport-get'),
  qbWebPortSet: (port) => ipcRenderer.invoke('qb-webport-set', port),
  qbModeGet: () => ipcRenderer.invoke('qb-mode-get'),
  qbModeSet: (mode) => ipcRenderer.invoke('qb-mode-set', mode),
  // Подключение и автонастройка Web UI без ручной возни в qBittorrent
  qbWebConnect: () => ipcRenderer.invoke('qb-webconnect'),
  qbAutoSetup: (port) => ipcRenderer.invoke('qb-autosetup', port),
  qbWebCredsGet: () => ipcRenderer.invoke('qb-webcreds-get'),
  qbWebCredsSet: (user, pass) => ipcRenderer.invoke('qb-webcreds-set', { user, pass }),
  httpDownload: (opts) => ipcRenderer.invoke('http-download-start', opts),
  httpRelink: (id, url) => ipcRenderer.send('http-relink', { id, url }),
  onHttpLinkExpired: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('http-link-expired', handler);
    return () => ipcRenderer.removeListener('http-link-expired', handler);
  },
  // Подписки возвращают функцию отписки — иначе каждое открытие страницы добавляло обработчик
  onTorrentUpdate: (callback) => {
    const handler = (_event, downloads) => callback(downloads);
    ipcRenderer.on('torrent-updates', handler);
    return () => ipcRenderer.removeListener('torrent-updates', handler);
  },
  // Installation
  installGame: (id, opts) => ipcRenderer.invoke('install-game', id, opts),
  // итог проверки Защитником Windows после скачивания (уходит в каталог для других игроков)
  onScanResult: (cb) => {
    const handler = (_e, r) => cb(r);
    ipcRenderer.on('scan-result', handler);
    return () => ipcRenderer.removeListener('scan-result', handler);
  },
  installedGames: () => ipcRenderer.invoke('installed-games'),
  // название игры из каталога для записи об установке (оверлей, «Играет в …»)
  setGameTitle: (id, title) => ipcRenderer.invoke('set-game-title', id, title),
  // opts.skipRedistCheck — запустить, не проверяя OpenAL/DirectX/Visual C++
  launchGame: (id, opts) => ipcRenderer.invoke('launch-game', id, opts),
  // поставить OpenAL/DirectX/Visual C++ установщиком из папки игры
  runRedist: (id, installerPath) => ipcRenderer.invoke('run-redist', id, installerPath),
  openDefenderHistory: () => ipcRenderer.invoke('open-defender-history'),
  pickGameExe: () => ipcRenderer.invoke('pick-exe'),
  addLocalGame: (opts) => ipcRenderer.invoke('add-local-game', opts),
  setGameExe: (id, exePath) => ipcRenderer.invoke('set-game-exe', id, exePath),
  // Пути скачивания/установки (машинные настройки, Настройки → Хранилище)
  appPathsGet: () => ipcRenderer.invoke('paths:get'),
  appPathsSet: (patch) => ipcRenderer.invoke('paths:set', patch),
  uninstallGame: (id) => ipcRenderer.invoke('uninstall-game', id),
  // после тихой установки не нашлось кряка: переустановить с мастером репака или оставить как есть
  reinstallWithWizard: (id) => ipcRenderer.invoke('install-reinstall-wizard', id),
  installFromSetup: (id) => ipcRenderer.invoke('install-from-setup', id),
  crackDismiss: (id) => ipcRenderer.invoke('install-crack-dismiss', id),
  applyCrack: (id, optionId) => ipcRenderer.invoke('install-apply-crack', id, optionId),
  revealGame: (id) => ipcRenderer.invoke('reveal-game', id),
  storageScan: (force) => ipcRenderer.invoke('storage-scan', force),
  // перенос игр из прежних папок лаунчера (AppData, прежний диск) в текущую папку игр
  gamesMoveList: () => ipcRenderer.invoke('games-move:list'),
  gamesMoveStart: () => ipcRenderer.invoke('games-move:start'),
  onGamesMoveProgress: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('games-move:progress', handler);
    return () => ipcRenderer.removeListener('games-move:progress', handler);
  },
  diskSpace: () => ipcRenderer.invoke('disk-space'),
  createShortcut: (id) => ipcRenderer.invoke('create-shortcut', id),
  // Автоперевод игры на русский (офлайн): статус, запуск, отмена, откат, прогресс
  translatorStatus: (id, opts) => ipcRenderer.invoke('translator:status', id, opts),
  translatorRun: (id, opts) => ipcRenderer.invoke('translator:run', id, opts),
  translatorSetKey: (id, key) => ipcRenderer.invoke('translator:set-key', id, key),
  translatorCancel: () => ipcRenderer.invoke('translator:cancel'),
  translatorRevert: (id) => ipcRenderer.invoke('translator:revert', id),
  onTranslatorProgress: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('translator-progress', handler);
    return () => ipcRenderer.removeListener('translator-progress', handler);
  },
  // идущие установки (их состояние переживает переход между страницами)
  getInstallStatus: () => ipcRenderer.invoke('install-status'),
  onInstallProgress: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('install-progress', handler);
    return () => ipcRenderer.removeListener('install-progress', handler);
  },
  versions: {
    node: process.versions.node,
    chrome: process.versions.chrome,
    electron: process.versions.electron,
  },
})
