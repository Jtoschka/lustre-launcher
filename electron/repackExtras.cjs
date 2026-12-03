// repackExtras.cjs — дополнительные файлы раздачи, которые лаунчер сам не ставит: DLC, «Addition»,
// бонусы, обновления, отдельные установщики. Раньше игрок о них не узнавал: то, что лежало рядом с
// игрой, уезжало в _extras, а раздача (вместе с установщиками DLC) удалялась после установки.
// Ставить их автоматически нельзя — у каждого репака своя схема, — поэтому только находим и сообщаем.
const fs = require('node:fs')
const path = require('node:path')

// Слова в названиях папок и файлов дополнений (латиница — с границами слова, кириллица — по корню)
const EXTRA_NAME_RE = /(?:^|[^a-z])(dlcs?|additions?|add-?ons?|bonus(?:es)?|extras?|soundtrack|ost|artbook|updates?|patch(?:es)?|hotfix(?:es)?|lang(?:uage)?[ _-]?packs?|mods?)(?:[^a-z]|$)|дополнени|бонус|обновлени|патч|саундтрек|русификатор/i
const INSTALLER_NAME_RE = /^(setup|install|installer)([ _\-.].*)?\.(exe|msi)$/i
const ITEM_FILE_RE = /\.(exe|msi|zip|rar|7z|iso)$/i
// служебное: библиотеки и среды (их ставит сама игра или игрок по желанию), проверка файлов, тексты.
// Папка FAQ / F.A.Q не пропускается: репакеры кладут туда не только инструкции, но и патчи,
// русификаторы, DLC — их игрок должен увидеть (сами инструкции отсеиваются по .txt / .nfo / readme)
const SKIP_RE = /redist|directx|dxsetup|vcredist|vc_redist|dotnet|physx|openal|xnafx|ue[345]prereq|quicksfv|\.sfv$|\.md5$|^md5$|readme|\.nfo$|\.txt$|\.url$|\.ico$|\.jpe?g$|\.png$/i
const MAX_ITEMS = 12

const isSkipped = (rel) => rel.split(/[\\/]+/).some((seg) => SKIP_RE.test(seg))

/** Пункты из папки: подходящие по названию папки и файлы до глубины maxDepth (внутрь найденной папки не идём) */
function scan(root, maxDepth, mainInstaller) {
  const items = []
  const walk = (dir, depth) => {
    let entries = []
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      const full = path.join(dir, e.name)
      const rel = path.relative(root, full)
      if (isSkipped(rel) || e.name.startsWith('.lustre')) continue
      if (e.isDirectory()) {
        if (EXTRA_NAME_RE.test(e.name)) items.push({ name: rel, path: full, type: 'folder' })
        else if (depth < maxDepth) walk(full, depth + 1)
      } else if (e.isFile() && ITEM_FILE_RE.test(e.name)) {
        const extraByName = EXTRA_NAME_RE.test(e.name)
        // второй установщик рядом с основным (основной уже поставлен)
        const otherInstaller = INSTALLER_NAME_RE.test(e.name) && (!mainInstaller || path.resolve(full).toLowerCase() !== path.resolve(mainInstaller).toLowerCase())
        if (extraByName || otherInstaller) items.push({ name: rel, path: full, type: 'file' })
      }
    }
  }
  walk(root, 0)
  return items
}

const inside = (p, dir) => {
  const a = path.resolve(p).toLowerCase()
  const b = path.resolve(dir).toLowerCase()
  return a === b || a.startsWith(b + path.sep)
}

// ---------- инструкции раздачи ----------
// Тексты, где репакер пишет, как ставить дополнения: всё из папок FAQ / F.A.Q и файлы с говорящими
// названиями (readme, «Инструкция», «Как установить»…) в корне раздачи. Лаунчер их показывает,
// но не исполняет: это свободный текст, у каждого репакера своя схема.
const INSTRUCTION_EXT_RE = /\.(txt|nfo|md|html?|pdf|rtf)$/i
const INSTRUCTION_NAME_RE = /read.?me|f\.?a\.?q|install|установ|инструкц|how.?to|прочт|прочит|важно|notes|info|описани|руководств/i
const FAQ_DIR_RE = /^f[ ._]*a[ ._]*q\.?$/i
// не инструкции: лицензии, логи, списки файлов
const NOT_INSTRUCTION_RE = /licen[cs]e|eula|copying|credits|third.?party|log\.txt$|\.log$|changelog|^steam_appid\.txt$|^md5|\.sfv$/i
const MAX_INSTRUCTIONS = 8
const MAX_INSTRUCTION_BYTES = 2 * 1024 * 1024

/** Порядок в списке: про установку — первыми, читаемые в лаунчере — раньше PDF/RTF */
function instructionRank(name) {
  const base = path.basename(name)
  let r = /install|установ|инструкц|how.?to|как /i.test(base) ? 0 : /read.?me|f\.?a\.?q|важно|прочт|прочит/i.test(base) ? 1 : 2
  if (/\.(pdf|rtf)$/i.test(base)) r += 3
  return r
}

/** Инструкции в папке: всё текстовое в FAQ-папках (до глубины 2) и говорящие файлы в корне */
function scanInstructions(root, inFaqOnly = false) {
  const out = []
  const add = (full, rel) => {
    try { if (fs.statSync(full).size > MAX_INSTRUCTION_BYTES) return } catch { return }
    out.push({ name: rel, path: full })
  }
  const walk = (dir, depth, inFaq) => {
    let entries = []
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      const full = path.join(dir, e.name)
      const rel = path.relative(root, full)
      if (e.isDirectory()) {
        const faq = inFaq || FAQ_DIR_RE.test(e.name)
        // в обычные папки игры не спускаемся: там лицензии движка и прочие тексты
        if (faq && depth < 3) walk(full, depth + 1, true)
        else if (depth === 0 && /^(_extras|extras?|bonus)$/i.test(e.name)) walk(full, depth + 1, false)
      } else if (e.isFile() && INSTRUCTION_EXT_RE.test(e.name) && !NOT_INSTRUCTION_RE.test(e.name)) {
        // .nfo в корне раздачи — заметки релиза, в них часто и порядок установки
        const rootNfo = depth === 0 && /\.nfo$/i.test(e.name)
        if (inFaq || (!inFaqOnly && (INSTRUCTION_NAME_RE.test(e.name) || rootNfo))) add(full, rel)
      }
    }
  }
  walk(root, 0, false)
  return out
}

/**
 * Дополнения раздачи после установки.
 *  dest — папка установленной игры (там может быть _extras), contentPath — скачанная раздача,
 *  mainInstaller — установщик, который уже запускали (его не считаем дополнением).
 * { items: [{ name, path, type, where }], instructions: [{ name, path }], extrasDir, distribution }:
 *  extrasDir — _extras с дополнениями, distribution — раздача, если дополнения лежат в ней
 *  (тогда её нельзя удалять после установки); instructions — тексты, как их ставить.
 */
function findRepackExtras({ dest, contentPath, mainInstaller }) {
  const extrasDir = dest ? path.join(dest, '_extras') : ''
  const fromExtras = extrasDir && fs.existsSync(extrasDir)
    ? scan(extrasDir, 1, mainInstaller).map((i) => ({ ...i, name: path.join('_extras', i.name), where: 'extras' }))
    : []
  const separateDistribution = contentPath && fs.existsSync(contentPath) && !(dest && inside(contentPath, dest))
  const fromDistribution = separateDistribution
    ? scan(contentPath, 2, mainInstaller).map((i) => ({ ...i, where: 'distribution' }))
    : []
  const items = [...fromExtras, ...fromDistribution].slice(0, MAX_ITEMS)

  // инструкции: из раздачи, а у портативных сборок (раздача = папка игры) — из её FAQ-папок
  const seen = new Set()
  const instructions = [
    ...(separateDistribution ? scanInstructions(contentPath) : []),
    // в папке игры — только FAQ-папки (в т.ч. в _extras): в корне игры лицензии и readme движка
    ...(dest && fs.existsSync(dest) ? scanInstructions(dest, true) : []),
  ].filter((i) => {
    const k = path.resolve(i.path).toLowerCase()
    if (seen.has(k)) return false
    seen.add(k)
    return true
  }).sort((a, b) => instructionRank(a.name) - instructionRank(b.name)).slice(0, MAX_INSTRUCTIONS)

  return {
    items,
    instructions,
    extrasDir: fromExtras.length ? extrasDir : null,
    distribution: fromDistribution.length ? contentPath : null,
  }
}

// ---------- чтение текста инструкции ----------

const READABLE_EXT_RE = /\.(txt|nfo|md|html?)$/i

/**
 * Текст инструкции в правильной кодировке. Русские репаки часто пишут в Windows-1251, .nfo с
 * ASCII-артом — в CP866/437; в «Блокноте» такие файлы превращаются в кракозябры.
 * { text } или { external: true } для PDF / RTF (их открывает внешняя программа).
 */
function readInstruction(file) {
  if (!READABLE_EXT_RE.test(file)) return { external: true }
  const buf = fs.readFileSync(file).subarray(0, MAX_INSTRUCTION_BYTES)
  let text
  if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) text = buf.subarray(3).toString('utf8')
  else if (buf[0] === 0xff && buf[1] === 0xfe) text = buf.subarray(2).toString('utf16le')
  else if (buf[0] === 0xfe && buf[1] === 0xff) text = Buffer.from(buf.subarray(2)).swap16().toString('utf16le')
  else {
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(buf)
    } catch {
      text = new TextDecoder(/\.nfo$/i.test(file) ? 'ibm866' : 'windows-1251').decode(buf)
    }
  }
  if (/\.html?$/i.test(file)) {
    text = text.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?>|<\/(p|div|li|h\d|tr)>/gi, '\n')
      .replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  }
  return { text: text.replace(/\r\n?/g, '\n').replace(/\n{4,}/g, '\n\n\n').trim() }
}

module.exports = { findRepackExtras, readInstruction, EXTRA_NAME_RE }
