'use strict'
// Папки сохранений GOG-версий игр. Установщик GOG выполняет goggame-<id>.script, и одно из
// действий — «savePath»: создать папку сохранений (Hotline Miami: «Документы\My Games\HotlineMiami»).
// Репаки GOG-версий этот скрипт не выполняют, и некоторые игры без папки падают на старте:
// HotlineGL.exe — со сбоем MSVCR100.dll (0xc0000417) через секунду после запуска.
// Перед запуском лаунчер создаёт такие папки сам. Создаются только папки внутри профиля
// пользователя или папки игры.

const fs = require('fs')
const path = require('path')
const os = require('os')

function userDirs(appDir) {
  let docs = ''
  let appData = process.env.APPDATA || ''
  try {
    const { app } = require('electron')
    docs = app.getPath('documents')
    appData = app.getPath('appData')
  } catch { /* вне Electron (тесты) */ }
  const home = os.homedir()
  if (!docs) docs = path.join(home, 'Documents')
  return {
    userdocs: docs,
    userappdata: appData || path.join(home, 'AppData', 'Roaming'),
    localappdata: process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'),
    userprofile: home,
    savedgames: path.join(home, 'Saved Games'),
    app: appDir,
  }
}

/** Папки «savePath» из goggame-*.script в корне игры */
function gogSavePaths(installPath) {
  if (!installPath) return []
  let files
  try { files = fs.readdirSync(installPath).filter((f) => /^goggame-\d+\.script$/i.test(f)) } catch { return [] }
  const vars = userDirs(installPath)
  const out = []
  for (const f of files) {
    let script
    try { script = JSON.parse(fs.readFileSync(path.join(installPath, f), 'utf8')) } catch { continue }
    for (const a of Array.isArray(script?.actions) ? script.actions : []) {
      const inst = a?.install
      const raw = inst?.action === 'savePath' && inst?.arguments?.type !== 'file' ? inst?.arguments?.savePath : ''
      if (typeof raw !== 'string' || !raw) continue
      let unknown = false
      const resolved = raw.replace(/\{(\w+)\}/g, (_, k) => {
        const v = vars[k.toLowerCase()]
        if (!v) unknown = true
        return v || ''
      })
      if (unknown) continue
      const dir = path.resolve(resolved)
      const allowed = [os.homedir(), installPath].some((root) => dir.toLowerCase().startsWith(path.resolve(root).toLowerCase() + path.sep))
      if (allowed) out.push(dir)
    }
  }
  return [...new Set(out)]
}

/** Создать недостающие папки сохранений GOG; возвращает созданные */
function ensureGogSavePaths(installPath) {
  const created = []
  for (const dir of gogSavePaths(installPath)) {
    if (fs.existsSync(dir)) continue
    try {
      fs.mkdirSync(dir, { recursive: true })
      created.push(dir)
    } catch (err) {
      console.warn('[Launch] не удалось создать папку сохранений GOG:', dir, err?.message)
    }
  }
  if (created.length) console.log('[Launch] созданы папки сохранений GOG:', created.join(', '))
  return created
}

module.exports = { gogSavePaths, ensureGogSavePaths }
