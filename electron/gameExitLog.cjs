// Игра закрылась сразу после запуска: ищем в её папке журнал, который она успела записать,
// и вытаскиваем строки с ошибкой — их покажем игроку и попросим прислать в поддержку.
const fs = require('node:fs')
const path = require('node:path')

const MAX_DEPTH = 3
const MAX_ENTRIES = 5000
const MAX_LOG_BYTES = 4 * 1024 * 1024
const TAIL_BYTES = 64 * 1024
const MAX_LINES = 4
const MAX_LINE_LEN = 300
const LOG_EXT_RE = /\.(log|txt)$/i
const SKIP_DIR_RE = /^(\.lustre-original|_redist|redist|directx|_commonredist|__installer)$/i
const ERROR_RE = /error|ошибк|fail|fatal|exception|crash|заблокир|blocked|denied|не удалось|cannot|can't|unable/i

/** Журналы (.log/.txt) в папке игры, изменённые после запуска — самые свежие первыми. */
function recentLogs(root, sinceMs) {
  const found = []
  let seen = 0
  const walk = (dir, depth) => {
    let items
    try { items = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const it of items) {
      if (++seen > MAX_ENTRIES) return
      const full = path.join(dir, it.name)
      if (it.isDirectory()) {
        if (depth < MAX_DEPTH && !SKIP_DIR_RE.test(it.name)) walk(full, depth + 1)
      } else if (LOG_EXT_RE.test(it.name)) {
        try {
          const st = fs.statSync(full)
          if (st.mtimeMs >= sinceMs && st.size > 0 && st.size <= MAX_LOG_BYTES) found.push({ file: full, mtimeMs: st.mtimeMs, size: st.size })
        } catch {}
      }
    }
  }
  walk(root, 0)
  return found.sort((a, b) => b.mtimeMs - a.mtimeMs)
}

// Конец файла: UTF-16 LE (с BOM) или UTF-8
function readTail(file, size) {
  const fd = fs.openSync(file, 'r')
  try {
    const head = Buffer.alloc(2)
    fs.readSync(fd, head, 0, 2, 0)
    const utf16 = head[0] === 0xff && head[1] === 0xfe
    let start = Math.max(0, size - TAIL_BYTES)
    if (utf16 && start % 2) start += 1
    const buf = Buffer.alloc(size - start)
    fs.readSync(fd, buf, 0, buf.length, start)
    return utf16 ? buf.toString('utf16le').replace(/^﻿/, '') : buf.toString('utf8')
  } finally {
    fs.closeSync(fd)
  }
}

/**
 * Строки с ошибкой из свежего журнала игры, или null, если игра ничего похожего не записала.
 * { file: путь относительно папки игры, lines: [...] }
 */
function findGameErrorLog(installPath, sinceMs) {
  if (!installPath || !fs.existsSync(installPath)) return null
  for (const log of recentLogs(installPath, sinceMs - 5000).slice(0, 5)) {
    let text
    try { text = readTail(log.file, log.size) } catch { continue }
    const lines = text.split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && ERROR_RE.test(l))
    if (!lines.length) continue
    // повторяющиеся строки — один раз, берём последние (ближе всего к закрытию игры)
    const unique = [...new Set(lines)].slice(-MAX_LINES)
      .map((l) => (l.length > MAX_LINE_LEN ? `${l.slice(0, MAX_LINE_LEN)}…` : l))
    return { file: path.relative(installPath, log.file) || path.basename(log.file), lines: unique }
  }
  return null
}

module.exports = { findGameErrorLog }
