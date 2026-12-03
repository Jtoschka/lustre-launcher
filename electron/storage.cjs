// storage.cjs — хранилище: диски, размеры папок игр, выбор дисков для загрузок и установки
// (Настройки → Хранилище). Вынесено из main.js без изменения поведения.
//
// IPC регистрируется в registerIpc(), а не при загрузке модуля: main.js импортирует модули
// раньше, чем оборачивает ipcMain.handle/on проверкой отправителя (trustedSender).
const { BrowserWindow, dialog } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { runPs } = require('./powershell.cjs')
const { loadRegistry, listDrives, getGamesDir, loadAppPaths, saveAppPaths, systemDrive, normalizeDrive } = require('./installer.cjs')

const cfg = {
  getMainWindow: () => null, // окно для диалога «Нет доступа к диску»
  getDownloadDir: () => '',  // папка скачиваний (выбранный диск или папка по умолчанию)
}

/** Вызвать из main.js до регистрации IPC */
function init(options) {
  Object.assign(cfg, options)
}

async function dirSize(dir) {
  let total = 0
  const stack = [dir]
  while (stack.length) {
    const cur = stack.pop()
    let entries
    try { entries = await fs.promises.readdir(cur, { withFileTypes: true }) } catch { continue }
    for (const e of entries) {
      const p = path.join(cur, e.name)
      try {
        if (e.isDirectory()) stack.push(p)
        else if (e.isFile()) total += (await fs.promises.stat(p)).size
      } catch { /* пропускаем недоступные файлы */ }
    }
  }
  return total
}

let storageCache = { at: 0, data: null }

// --- Диски скачивания и установки (машинные настройки, см. Настройки → Хранилище) ---
// Папку пользователь не выбирает: только диск, папки на нём задаёт лаунчер.
function pathsView(extra = {}) {
  const p = loadAppPaths()
  return {
    askDownloadDir: p.askDownloadDir !== false,
    askInstallDir: p.askInstallDir !== false,
    launchAtLogin: p.launchAtLogin === true,
    autoInstallSetups: p.autoInstallSetups !== false,
    storageSetupDone: p.storageSetupDone === true,
    systemDrive: systemDrive(),
    downloadDrive: normalizeDrive(p.downloadDrive) || systemDrive(),
    installDrive: normalizeDrive(p.installDrive) || systemDrive(),
    drives: listDrives(),
    downloadPath: cfg.getDownloadDir(),
    installPath: getGamesDir(),
    ...extra,
  }
}

const PATH_FLAGS = ['askDownloadDir', 'askInstallDir', 'autoInstallSetups', 'storageSetupDone']

// Окно «Где хранить игры» — только новым игрокам. У кого уже есть установленные игры, загрузки
// или выбранный диск, выбор считается сделанным: место хранения у них менять не нужно.
function markStorageSetupForExistingUsers() {
  const p = loadAppPaths()
  if (p.storageSetupDone) return
  const hasGames = loadRegistry().length > 0
  const hasDrive = !!normalizeDrive(p.installDrive) || !!normalizeDrive(p.downloadDrive)
  let hasDownloads = false
  try { hasDownloads = fs.readdirSync(cfg.getDownloadDir()).length > 0 } catch { /* папки ещё нет */ }
  if (hasGames || hasDrive || hasDownloads) saveAppPaths({ storageSetupDone: true })
}


// Папка лаунчера на диске: создать и проверить, что в неё можно писать (папка могла остаться
// от другой установки Windows и быть доступной только для чтения)
function tryDriveFolder(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true })
    const probe = path.join(dir, `.lustre-write-${process.pid}`)
    fs.writeFileSync(probe, 'ok')
    fs.rmSync(probe, { force: true })
    return null
  } catch (err) {
    return err?.code || 'UNKNOWN'
  }
}


// Создать папку с правами администратора и выдать текущему пользователю право на изменение
// (окно запроса прав Windows покажет сама система)
async function fixDriveFolderAccess(drive, dir) {
  const root = path.join(drive, 'Lustre')
  const user = `${process.env.USERDOMAIN || ''}\\${process.env.USERNAME || ''}`.replace(/^\\/, '')
  const q = (s) => `'${String(s).replace(/'/g, "''")}'`
  const inner = [
    `New-Item -ItemType Directory -Force -Path ${q(dir)} | Out-Null`,
    `icacls ${q(root)} /grant ${q(`${user}:(OI)(CI)M`)} /T /C | Out-Null`,
  ].join('; ')
  const encoded = Buffer.from(inner, 'utf16le').toString('base64')
  const outer = `try { Start-Process powershell.exe -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile','-NonInteractive','-EncodedCommand','${encoded}'; 'OK' } catch { 'CANCEL' }`
  return (await runPs(outer, 120000)) === 'OK'
}

/** Понятная причина, почему лаунчер не может писать на диск */
async function driveErrorText(drive, code) {
  const d = drive.slice(0, 2)
  if (code === 'EROFS') return `Диск ${d} доступен только для чтения (CD/DVD, подключённый образ или флешка с защитой от записи). Выберите другой диск.`
  if (code === 'ENOSPC') return `На диске ${d} нет свободного места.`
  if (code === 'EPERM' || code === 'EACCES') {
    const cfa = await runPs('(Get-MpPreference).EnableControlledFolderAccess')
    if (cfa === '1') {
      return `Защитник Windows не даёт лаунчеру писать на диск ${d}: включён «Контролируемый доступ к папкам». ` +
        'Откройте «Безопасность Windows» → «Защита от вирусов и угроз» → «Управление защитой от программ-шантажистов» → ' +
        '«Разрешить работу приложения через контролируемый доступ к папкам» и добавьте Lustre.'
    }
    return `Windows не разрешает создавать папки на диске ${d} (нет прав на запись — часто так бывает с диском от другой установки Windows). ` +
      `Создайте папку ${d}\\Lustre вручную и в её свойствах на вкладке «Безопасность» дайте своей учётной записи право «Изменение», либо выберите другой диск.`
  }
  return `Нет доступа к диску ${d}: лаунчер не может создать на нём свою папку (${code}).`
}

/** IPC хранилища (Настройки → Хранилище, сводка «ПАМЯТЬ» в библиотеке) */
function registerIpc(ipcMain) {
  // Реальные данные о дисках (statfs, без обхода файлов) — быстрая сводка
  // «ПАМЯТЬ» в библиотеке. storage-scan для сравнения обходит все игры.
  ipcMain.handle('disk-space', () => ({ drives: listDrives(), gamesDir: getGamesDir() }))

  ipcMain.handle('storage-scan', async (e, force = false) => {
    if (!force && storageCache.data && Date.now() - storageCache.at < 60000) return storageCache.data

    const drives = listDrives()

    const games = []
    for (const g of loadRegistry()) {
      let size = 0
      if (g.installPath && fs.existsSync(g.installPath)) size = await dirSize(g.installPath)
      games.push({
        id: g.id,
        name: g.name,
        installPath: g.installPath || '',
        exePath: g.exePath || null,
        kind: g.kind || '',
        size,
        lastPlayedAt: g.lastPlayedAt || null,
        installedAt: g.installedAt || null,
        playtimeMs: g.playtimeMs || 0,
      })
    }

    const downloadsPath = cfg.getDownloadDir()
    const downloadsSize = fs.existsSync(downloadsPath) ? await dirSize(downloadsPath) : 0

    const data = {
      drives,
      games,
      gamesDir: getGamesDir(),
      downloadsPath,
      downloadsSize,
      scannedAt: Date.now(),
    }
    storageCache = { at: Date.now(), data }
    return data
  })

  ipcMain.handle('paths:get', () => pathsView())

  ipcMain.handle('paths:set', async (e, patch) => {
    const input = patch && typeof patch === 'object' ? patch : {}
    const next = {}
    for (const key of PATH_FLAGS) if (typeof input[key] === 'boolean') next[key] = input[key]
    for (const key of ['downloadDrive', 'installDrive']) {
      if (!(key in input)) continue
      const drive = normalizeDrive(input[key])
      if (!drive || !listDrives().some((d) => d.root === drive)) return pathsView({ error: 'Этот диск сейчас недоступен' })
      // на системном диске — папки по умолчанию в данных лаунчера
      const value = drive === systemDrive() ? '' : drive
      if (value) {
        const dir = path.join(drive, 'Lustre', key === 'downloadDrive' ? 'Downloads' : 'Games')
        let code = tryDriveFolder(dir)
        // нет прав — предлагаем исправить с правами администратора и пробуем ещё раз
        if (code === 'EPERM' || code === 'EACCES') {
          const win = BrowserWindow.fromWebContents(e.sender) || cfg.getMainWindow()
          const { response } = await dialog.showMessageBox(win, {
            type: 'warning',
            title: 'Нет доступа к диску',
            message: `Windows не разрешает лаунчеру создать папку на диске ${drive.slice(0, 2)}`,
            detail: `Лаунчер может создать папку ${path.join(drive, 'Lustre')} с правами администратора и разрешить вашей учётной записи записывать в неё. Windows попросит подтверждение.`,
            buttons: ['Исправить', 'Отмена'],
            defaultId: 0,
            cancelId: 1,
            noLink: true,
          })
          if (response === 0 && await fixDriveFolderAccess(drive, dir)) code = tryDriveFolder(dir)
        }
        if (code) return pathsView({ error: await driveErrorText(drive, code) })
      }
      next[key] = value
    }
    saveAppPaths(next)
    storageCache = { at: 0, data: null } // другой диск — пересчитаем сводку хранилища
    return pathsView()
  })
}

module.exports = { init, registerIpc, markStorageSetupForExistingUsers }
