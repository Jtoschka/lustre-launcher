'use strict'
// gameMove.cjs — перенос установленных игр в текущую папку игр. Раньше игры по умолчанию
// ставились в AppData (C:\Users\<имя>\AppData\Roaming\LustreHub\games), теперь — в
// C:\Lustre\Games. Игры из прежних папок лаунчера (старая папка в AppData, прежний диск)
// лаунчер предлагает перенести, а не удалять и ставить заново: папка переносится целиком,
// пути в реестре игр и ярлык на рабочем столе обновляются.
//
// Не переносятся игры, поставленные своим установщиком (есть запись в «Установленных
// приложениях» Windows): их деинсталлятор и запись ведут в старую папку.
//
// IPC регистрируется в registerIpc(), а не при загрузке модуля (см. storage.cjs).
const { app } = require('electron')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const installer = require('./installer.cjs')
const uninstallEntry = require('./uninstallEntry.cjs')

/** Прежние папки игр лаунчера, кроме текущей */
function oldGamesDirs() {
  const current = installer.getGamesDir()
  return installer.legacyDirs('legacyInstallDirs').filter((d) => !installer.samePath(d, current) && fs.existsSync(d))
}

/** Игры из прежних папок лаунчера, которые есть на диске */
function movableGames() {
  const dirs = oldGamesDirs()
  if (!dirs.length) return []
  return installer.loadRegistry().filter((g) => g?.installPath && g.kind !== 'external' &&
    dirs.some((d) => installer.isInside(g.installPath, d)) && fs.existsSync(g.installPath))
}

// Строковые поля записи, начинающиеся со старой папки игры, переводим на новую
function rebaseEntry(entry, from, to) {
  const out = { ...entry }
  const prefix = path.resolve(from).toLowerCase()
  for (const [k, v] of Object.entries(entry)) {
    if (typeof v !== 'string' || !v) continue
    const abs = path.resolve(v)
    if (abs.toLowerCase() === prefix || abs.toLowerCase().startsWith(prefix + path.sep)) {
      out[k] = to + abs.slice(prefix.length)
    }
  }
  return out
}

async function moveDir(src, dest) {
  try {
    await fs.promises.rename(src, dest)
    return
  } catch (err) {
    if (err?.code !== 'EXDEV') throw err // занято (игра запущена, открыта папка) — не трогаем
  }
  // другой диск: копия, затем удаление исходника; не скопировалось — убираем недоделанную копию
  try {
    await fs.promises.cp(src, dest, { recursive: true, errorOnExist: true })
  } catch (err) {
    await fs.promises.rm(dest, { recursive: true, force: true }).catch(() => {})
    throw err
  }
  await fs.promises.rm(src, { recursive: true, force: true }).catch(() => {})
}

function desktopShortcut(name) {
  let desktop
  try { desktop = app.getPath('desktop') } catch { desktop = path.join(os.homedir(), 'Desktop') }
  return path.join(desktop, `${installer.sanitizeName(name)}.lnk`)
}

const reasonText = (err) => {
  if (err?.code === 'EBUSY' || err?.code === 'EPERM' || err?.code === 'EACCES') return 'файлы заняты — закройте игру и окна Проводника с её папкой'
  if (err?.code === 'ENOSPC') return 'не хватает места на диске'
  return err?.message || 'ошибка переноса'
}

let moving = false

/** Перенести игры; onProgress({ done, total, name }) */
async function moveGames(onProgress = () => {}) {
  if (moving) return { error: 'Перенос уже идёт' }
  moving = true
  const result = { moved: [], kept: [], failed: [] }
  try {
    const games = movableGames()
    const target = installer.getGamesDir()
    for (const [i, g] of games.entries()) {
      onProgress({ done: i, total: games.length, name: g.name })
      try {
        if ((await uninstallEntry.findUninstallEntries(g.installPath)).length > 0) {
          result.kept.push({ name: g.name, reason: 'поставлена своим установщиком — переносить нельзя' })
          continue
        }
        const dest = installer.uniqueDest(path.join(target, path.basename(g.installPath)))
        if (!installer.sameVolume(g.installPath, target)) {
          const need = await installer.pathSize(g.installPath)
          const free = installer.freeSpace(target)
          if (free != null && need > free) {
            result.failed.push({ name: g.name, reason: 'не хватает места на диске' })
            continue
          }
        }
        await moveDir(g.installPath, dest)
        // запись берём свежую: пока шёл перенос, лаунчер мог дописать наигранное время
        const list = installer.loadRegistry()
        const idx = list.findIndex((x) => x.id === g.id)
        if (idx >= 0) {
          list[idx] = rebaseEntry(list[idx], g.installPath, dest)
          installer.saveRegistry(list)
        }
        const lnk = desktopShortcut(g.name)
        const exe = idx >= 0 ? list[idx].exePath : null
        if (exe && fs.existsSync(lnk)) await installer.createDesktopShortcut(g.name, exe)
        result.moved.push({ name: g.name, path: dest })
      } catch (err) {
        console.warn('[GamesMove]', g.name, err?.message || err)
        result.failed.push({ name: g.name, reason: reasonText(err) })
      }
    }
    onProgress({ done: games.length, total: games.length, name: '' })
    return result
  } finally {
    moving = false
  }
}

function registerIpc(ipcMain) {
  ipcMain.handle('games-move:list', () => ({
    target: installer.getGamesDir(),
    games: movableGames().map((g) => ({ id: g.id, name: g.name, installPath: g.installPath })),
  }))
  ipcMain.handle('games-move:start', (e) => moveGames((p) => {
    if (!e.sender.isDestroyed()) e.sender.send('games-move:progress', p)
  }))
}

module.exports = { registerIpc, movableGames, moveGames, rebaseEntry }
