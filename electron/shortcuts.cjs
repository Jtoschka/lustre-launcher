// shortcuts.cjs — ярлыки лаунчера на рабочем столе и в меню «Пуск».
//
// Установщик NSIS создаёт их при первой установке, но после обновлений ярлык на рабочем столе
// пропадал (обновление через установщик снимает ярлыки старой версии), а самообновление
// (selfUpdate.cjs) установщик не запускает вовсе. Поэтому после каждой смены версии лаунчер сам
// проверяет ярлыки: если ни в общей папке, ни в папке пользователя нет ярлыка на Lustre.exe —
// создаёт его в папке пользователя (туда пишется без прав администратора).
const { app, shell } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const { loadAppPaths, saveAppPaths } = require('./installer.cjs')

const APP_ID = 'com.lustrehub.lustre-frontend'
const NAME = 'Lustre'

function locations() {
  const appData = process.env.APPDATA || path.join(app.getPath('home'), 'AppData', 'Roaming')
  const programData = process.env.PROGRAMDATA || 'C:\\ProgramData'
  const publicDir = process.env.PUBLIC || 'C:\\Users\\Public'
  return {
    desktop: { own: app.getPath('desktop'), shared: path.join(publicDir, 'Desktop') },
    startMenu: {
      own: path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
      shared: path.join(programData, 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    },
  }
}

const same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase()

/** Есть ли в папке (и её подпапках первого уровня — у «Пуска») ярлык на exe */
function hasShortcutTo(dir, exe, depth = 0) {
  let entries
  try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return false }
  for (const e of entries) {
    const full = path.join(dir, e.name)
    if (e.isFile() && e.name.toLowerCase().endsWith('.lnk')) {
      try {
        const { target } = shell.readShortcutLink(full)
        if (target && same(target, exe)) return true
      } catch { /* битый ярлык */ }
    } else if (e.isDirectory() && depth < 1) {
      if (hasShortcutTo(full, exe, depth + 1)) return true
    }
  }
  return false
}

function createShortcut(dir, exe) {
  fs.mkdirSync(dir, { recursive: true })
  const ok = shell.writeShortcutLink(path.join(dir, `${NAME}.lnk`), 'create', {
    target: exe,
    cwd: path.dirname(exe),
    icon: exe,
    iconIndex: 0,
    appUserModelId: APP_ID,
    description: 'Lustre — игровой лаунчер',
  })
  return ok
}

/**
 * Проверить ярлыки, если версия лаунчера сменилась с прошлой проверки (после установки или
 * обновления). Удалённый вручную ярлык вернётся при следующем обновлении — как у установщика
 * с createDesktopShortcut: "always".
 */
function ensureShortcuts() {
  if (process.platform !== 'win32' || !app.isPackaged) return
  const version = app.getVersion()
  if (loadAppPaths().shortcutsVersion === version) return
  const exe = process.execPath
  const loc = locations()
  const made = []
  try {
    if (!hasShortcutTo(loc.desktop.own, exe) && !hasShortcutTo(loc.desktop.shared, exe) && createShortcut(loc.desktop.own, exe)) made.push('рабочий стол')
    if (!hasShortcutTo(loc.startMenu.own, exe) && !hasShortcutTo(loc.startMenu.shared, exe) && createShortcut(loc.startMenu.own, exe)) made.push('меню «Пуск»')
  } catch (err) {
    console.warn('[Shortcuts] не удалось проверить ярлыки:', err?.message || err)
    return
  }
  if (made.length) console.log('[Shortcuts] восстановлены ярлыки:', made.join(', '))
  saveAppPaths({ shortcutsVersion: version })
}

module.exports = { ensureShortcuts, hasShortcutTo }
