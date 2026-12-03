#!/usr/bin/env node
// Проверка связей между модулями main-процесса (electron/): каждое имя, которое один модуль берёт у
// другого, должно быть в module.exports того модуля.
//
// Зачем: process-watcher.cjs брал saveRegistry из installer.cjs, который его не экспортировал, —
// накопление времени игры падало с «saveRegistry is not a function», ошибку глотал catch, и
// локальное время игры месяцами стояло на нуле. После разделения main.js на модули таких связей стало
// много, а Electron без запуска нужной ветки кода об ошибке не скажет.
//
// Проверяется без запуска Electron, разбором исходников:
//   const { a, b: c } = require('./x.cjs')      — a и b
//   const x = require('./x.cjs')  …  x.name     — name
//   import x from './x.cjs'  …  const { a } = x, x.name
//   import { a } from './x.cjs'                 — a
// Запуск: node scripts/dev/check-electron-imports.cjs [папка electron]  (код выхода 1 — есть ошибки)
const fs = require('node:fs')
const path = require('node:path')

const root = path.resolve(process.argv[2] || path.join(__dirname, '..', '..', 'electron'))

function listFiles(dir) {
  const out = []
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name)
    if (e.isDirectory()) { if (e.name !== 'node_modules') out.push(...listFiles(full)) } else if (/\.(c?js|mjs)$/.test(e.name)) out.push(full)
  }
  return out
}

// комментарии убираем, чтобы не принимать за обращения примеры в них; «//» внутри строк (URL) остаются
const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[\s;{}(),])\/\/.*$/gm, '$1')

/** Имена из module.exports = { … }; null — экспорт не объект-литерал (не проверяем) */
function exportedNames(src) {
  const m = /module\.exports\s*=\s*\{/.exec(src)
  if (!m) return null
  let i = m.index + m[0].length
  let depth = 1
  let cur = ''
  const parts = []
  for (; i < src.length && depth > 0; i++) {
    const ch = src[i]
    if (ch === '{' || ch === '(' || ch === '[') depth++
    if (ch === '}' || ch === ')' || ch === ']') depth--
    if (depth === 0) break
    if (ch === ',' && depth === 1) { parts.push(cur); cur = '' } else cur += ch
  }
  parts.push(cur)
  const names = new Set()
  let spread = false
  for (const raw of parts) {
    const p = raw.trim()
    if (!p) continue
    if (p.startsWith('...')) { spread = true; continue }
    const key = /^(?:async\s+)?['"]?([A-Za-z_$][\w$]*)['"]?/.exec(p)
    if (key) names.add(key[1])
  }
  return { names, spread }
}

const destructured = (body) => body.split(',').map((s) => s.trim()).filter(Boolean)
  .map((s) => s.replace(/^\.\.\..*/, '').split(/[:=]/)[0].trim()).filter((s) => /^[A-Za-z_$][\w$]*$/.test(s))

function resolveLocal(fromFile, spec) {
  const base = path.resolve(path.dirname(fromFile), spec)
  for (const c of [base, `${base}.cjs`, `${base}.js`, path.join(base, 'index.cjs')]) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c
  }
  return null
}

const files = listFiles(root)
const sources = new Map(files.map((f) => [f, stripComments(fs.readFileSync(f, 'utf8'))]))
const exportsCache = new Map()
const exportsOf = (file) => {
  // без комментариев: запятые в комментарии внутри module.exports ломали разбор
  if (!exportsCache.has(file)) exportsCache.set(file, exportedNames(stripComments(fs.readFileSync(file, 'utf8'))))
  return exportsCache.get(file)
}

const errors = []
const unchecked = new Set()
let checked = 0
const rel = (f) => path.relative(path.dirname(root), f).replace(/\\/g, '/')

for (const [file, src] of sources) {
  const uses = [] // { target, name, how }
  const aliases = new Map() // alias → target file
  const target = (spec) => {
    const t = resolveLocal(file, spec)
    if (!t) errors.push(`${rel(file)}: модуль «${spec}» не найден`)
    return t
  }
  let m
  // const { a, b } = require('./x')
  const reqDestr = /(?:const|let|var)\s*\{([^}]*)\}\s*=\s*require\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g
  while ((m = reqDestr.exec(src))) { const t = target(m[2]); if (t) for (const n of destructured(m[1])) uses.push({ target: t, name: n, how: 'require' }) }
  // const x = require('./x')
  const reqAlias = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*require\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g
  while ((m = reqAlias.exec(src))) { const t = target(m[2]); if (t) aliases.set(m[1], t) }
  // import x from './x'
  const impDefault = /import\s+([A-Za-z_$][\w$]*)\s+from\s+['"](\.{1,2}\/[^'"]+)['"]/g
  while ((m = impDefault.exec(src))) { const t = target(m[2]); if (t) aliases.set(m[1], t) }
  // import { a } from './x'
  const impNamed = /import\s*\{([^}]*)\}\s*from\s*['"](\.{1,2}\/[^'"]+)['"]/g
  while ((m = impNamed.exec(src))) { const t = target(m[2]); if (t) for (const n of destructured(m[1].replace(/\bas\b/g, ':'))) uses.push({ target: t, name: n, how: 'import' }) }
  for (const [alias, t] of aliases) {
    // const { a, b } = x
    const dRe = new RegExp(`(?:const|let|var)\\s*\\{([^}]*)\\}\\s*=\\s*${alias.replace(/\$/g, '\\$')}\\b(?!\\s*\\.)`, 'g')
    while ((m = dRe.exec(src))) for (const n of destructured(m[1])) uses.push({ target: t, name: n, how: `const { … } = ${alias}` })
    // x.name (не путь в строке импорта вроде './x.cjs')
    const pRe = new RegExp(`(?<![\\w$./'"\`\\\\-])${alias.replace(/\$/g, '\\$')}\\.([A-Za-z_$][\\w$]*)`, 'g')
    while ((m = pRe.exec(src))) uses.push({ target: t, name: m[1], how: `${alias}.${m[1]}` })
  }
  for (const u of uses) {
    const ex = exportsOf(u.target)
    if (!ex) { unchecked.add(rel(u.target)); continue }
    checked++
    if (!ex.names.has(u.name) && !ex.spread) errors.push(`${rel(file)}: «${u.name}» (${u.how}) не экспортируется из ${rel(u.target)}`)
  }
}

const unique = [...new Set(errors)]
if (unchecked.size) console.log(`не проверены (экспорт не объектом): ${[...unchecked].join(', ')}`)
if (unique.length) {
  console.error(`Связи модулей electron/: ошибок ${unique.length}`)
  for (const e of unique) console.error(`  ✗ ${e}`)
  process.exit(1)
}
console.log(`Связи модулей electron/: ок (${files.length} файлов, ${checked} обращений)`)
