// Обновление раздачи «поверх» установленной игры.
//
// Обычное обновление качает новую версию целиком (для GTA 6 это 224 ГБ) и ставит её рядом.
// Но если раздача — просто папка с файлами игры (не сжатый репак с установщиком), новую версию
// можно направить прямо в папку установленной игры: qBittorrent проверит файлы на диске
// и докачает только изменённые и новые. Неизменённые файлы (levels.rpf на 76 ГБ и т. п.)
// не качаются вовсе.
//
// Как это устроено:
//   1. торрент добавляется как обычно, но останавливается сразу после получения списка файлов
//      (stopCondition=MetadataReceived) — до скачивания хоть чего-то;
//   2. ищем, какой папке раздачи соответствует папка установленной игры (раздача «Root/Game/…»
//      могла встать как «Root» или как «Game»): считаем, сколько байт файлов раздачи уже лежит
//      в папке игры с тем же размером;
//   3. совпало достаточно — переносим торрент в папку игры (setLocation + renameFolder), файлы
//      вне этой папки не качаем (приоритет 0), запускаем проверку и докачку;
//      не совпало — торрент просто продолжает качаться обычным образом;
//   4. загрузка закончилась — «установка» сводится к тому, чтобы убрать торрент без удаления
//      файлов и обновить запись установленной игры (finishInPlace).
// Лишние файлы старой версии не удаляются: в папке игры могут лежать сохранения и настройки.

const fs = require('fs')
const path = require('path')

let deps = null // { qbRequest, qbResumeTorrent, loadRegistry, saveRegistry, dataFile }

function init(d) { deps = d }

const MIN_SHARE = 0.3 // доля байт раздачи, которая уже должна лежать в папке игры
const MIN_BYTES = 256 * 1024 * 1024
const METADATA_TIMEOUT = 5 * 60 * 1000
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ---- записи «этот торрент обновляет эту установленную игру» (переживают перезапуск) ----
function readAll() {
  try { return JSON.parse(fs.readFileSync(deps.dataFile, 'utf8')) || {} } catch { return {} }
}
function writeAll(all) {
  try { fs.writeFileSync(deps.dataFile, JSON.stringify(all, null, 2), 'utf8') } catch { /* не критично */ }
}
function getRecord(hash) { return readAll()[String(hash || '').toLowerCase()] || null }
function setRecord(hash, rec) {
  const all = readAll()
  if (rec) all[hash.toLowerCase()] = rec
  else delete all[hash.toLowerCase()]
  writeAll(all)
}

const fileSize = (p) => {
  try { const s = fs.statSync(p); return s.isFile() ? s.size : -1 } catch { return -1 }
}

/** Какой папке раздачи соответствует папка игры и сколько байт уже совпадает по размеру */
function bestMapping(files, installPath) {
  const prefixes = new Set([''])
  for (const f of files) {
    const parts = f.name.split('/')
    for (let d = 1; d < Math.min(parts.length, 4); d++) prefixes.add(parts.slice(0, d).join('/'))
  }
  let best = null
  for (const prefix of prefixes) {
    let total = 0
    let matched = 0
    for (const f of files) {
      if (prefix && !f.name.startsWith(prefix + '/')) continue
      const rel = prefix ? f.name.slice(prefix.length + 1) : f.name
      total += f.size
      if (fileSize(path.join(installPath, ...rel.split('/'))) === f.size) matched += f.size
    }
    if (total && (!best || matched > best.matched)) best = { prefix, total, matched }
  }
  return best
}

async function waitMetadata(hash) {
  const until = Date.now() + METADATA_TIMEOUT
  while (Date.now() < until) {
    const files = await deps.qbRequest(`/api/v2/torrents/files?hash=${hash}`).catch(() => null)
    if (Array.isArray(files) && files.length) return files
    await sleep(2000)
  }
  return null
}

/**
 * Торрент новой версии добавлен остановленным до получения метаданных. Пытаемся направить его
 * в папку установленной игры; не вышло — запускаем как обычную загрузку.
 * Вызывается без ожидания: окно не ждёт, пока придёт список файлов.
 */
async function prepareInPlace(hash, entryId, log = console.log) {
  let placed = false
  try {
    const entry = deps.loadRegistry().find((g) => g.id === entryId)
    const installPath = entry?.installPath
    if (!installPath || !fs.existsSync(installPath)) { log('[inplace] нет папки установленной игры'); return false }

    const files = await waitMetadata(hash)
    if (!files) { log('[inplace] список файлов не пришёл — обычная загрузка'); return false }
    const list = files.map((f, i) => ({ index: Number.isInteger(f.index) ? f.index : i, name: String(f.name).replace(/\\/g, '/'), size: Number(f.size) || 0 }))

    const best = bestMapping(list, installPath)
    if (!best || best.matched < MIN_BYTES || best.matched < best.total * MIN_SHARE) {
      log(`[inplace] совпадает мало (${best ? Math.round(best.matched / 1e6) : 0} из ${best ? Math.round(best.total / 1e6) : 0} МБ) — обычная загрузка`)
      return false
    }

    // куда положить торрент, чтобы его папка `prefix` оказалась папкой игры
    const location = best.prefix ? path.dirname(installPath) : installPath
    if (best.prefix) {
      const target = path.basename(installPath)
      if (best.prefix !== target) {
        await deps.qbRequest('/api/v2/torrents/renameFolder', 'POST', { hash, oldPath: best.prefix, newPath: target })
        // проверяем, что qBittorrent действительно переименовал (иначе файлы легли бы рядом)
        const after = await deps.qbRequest(`/api/v2/torrents/files?hash=${hash}`).catch(() => null)
        const ok = Array.isArray(after) && after.some((f) => String(f.name).replace(/\\/g, '/').startsWith(target + '/'))
        if (!ok) { log('[inplace] не удалось переименовать папку раздачи — обычная загрузка'); return false }
      }
      // файлы раздачи вне папки игры (описания, NFO) не качаем — иначе они легли бы рядом с играми
      const outside = list.filter((f) => !f.name.startsWith(best.prefix + '/')).map((f) => f.index)
      if (outside.length) await deps.qbRequest('/api/v2/torrents/filePrio', 'POST', { hash, id: outside.join('|'), priority: '0' }).catch(() => {})
    }
    await deps.qbRequest('/api/v2/torrents/setLocation', 'POST', { hashes: hash, location })
    setRecord(hash, { entryId, installPath, location, at: Date.now(), matched: best.matched, total: best.total })
    await deps.qbRequest('/api/v2/torrents/recheck', 'POST', { hashes: hash }).catch(() => {})
    placed = true
    log(`[inplace] ${hash}: обновление поверх «${installPath}», уже на месте ${Math.round(best.matched / 1e9)} из ${Math.round(best.total / 1e9)} ГБ`)
    return true
  } catch (e) {
    log('[inplace] ошибка, обычная загрузка: ' + (e?.message || e))
    if (!placed) setRecord(hash, null)
    return false
  } finally {
    // в любом случае торрент должен качаться дальше (после проверки — только недостающее)
    await deps.qbResumeTorrent(hash).catch(() => {})
  }
}

/**
 * Загрузка «поверх» закончилась: файлы уже в папке игры. Убираем торрент (файлы остаются)
 * и обновляем запись установленной игры. Возвращает результат установки или null, если
 * это не обновление поверх.
 */
async function finishInPlace(hash, catalogId) {
  const rec = getRecord(hash)
  if (!rec) return null
  await deps.qbRequest('/api/v2/torrents/delete', 'POST', { hashes: hash, deleteFiles: 'false' }).catch(() => {})
  setRecord(hash, null)
  // служебный файл qBittorrent с кусками пропущенных файлов (вне папки игры) — больше не нужен
  if (rec.location) fs.promises.rm(path.join(rec.location, `.${hash.toLowerCase()}.parts`), { force: true }).catch(() => {})
  const list = deps.loadRegistry()
  const entry = list.find((g) => g.id === rec.entryId)
  if (!entry) return { error: 'Запись установленной игры не найдена — файлы обновления лежат в ' + rec.installPath }
  entry.installedAt = Date.now()
  entry.sourceKey = `btih:${hash.toLowerCase()}`
  if (catalogId && !entry.catalogId) entry.catalogId = catalogId
  if (entry.exePath && !fs.existsSync(entry.exePath)) entry.exePath = null
  deps.saveRegistry(list)
  const saved = Math.max(0, rec.matched || 0)
  return {
    ok: true,
    kind: entry.kind || 'portable',
    id: entry.id,
    catalogId: entry.catalogId || catalogId || 0,
    installPath: entry.installPath,
    exePath: entry.exePath,
    inPlace: true,
    message: `Игра обновлена поверх установленной: ${Math.round(saved / 1e9)} ГБ не пришлось качать заново.`,
  }
}

/** Загрузку обновления убрали из списка — забыть, что она шла поверх игры */
function forget(hash) { setRecord(hash, null) }

module.exports = { init, prepareInPlace, finishInPlace, getRecord, forget }
