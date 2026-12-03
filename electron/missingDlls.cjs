'use strict'
// Проверка перед запуском: хватает ли игре системных библиотек. Без OpenAL, DirectX 9 или
// Visual C++ Windows не запускает игру и показывает окно «Система не обнаружила OpenAL32.dll»
// (Hotline Miami и другие). В Steam такие библиотеки ставит _CommonRedist, а лаунчер папки
// redist при установке пропускает, поэтому их нужно поставить отдельно.
//
// Из exe игры (и её DLL рядом с ним) читается таблица импорта. Сообщаем только о библиотеках
// известных пакетов: прочие DLL Windows может найти в WinSxS и других местах, и ложная
// тревога мешала бы запускать рабочие игры.

const fs = require('fs')
const path = require('path')

// Пакеты, которые ставятся отдельно, и их DLL
const REDISTS = [
  {
    id: 'openal',
    name: 'OpenAL',
    dll: /^openal32\.dll$/i,
    installer: /^oalinst\.exe$/i,
    url: 'https://www.openal.org/downloads/',
  },
  {
    id: 'directx',
    name: 'DirectX 9 (End-User Runtime)',
    dll: /^(d3dx9_\d+|d3dx10(_\d+)?|d3dx11_\d+|d3dcompiler_(3\d|4[0-3])|xinput1_[12]|xinput1_3|x3daudio1_\d|xaudio2_[0-7]|xapofx1_\d|d3dcsx_\d+)\.dll$/i,
    installer: /^dxsetup\.exe$/i,
    url: 'https://www.microsoft.com/download/details.aspx?id=35',
  },
  {
    id: 'vcredist',
    name: 'Visual C++ Redistributable',
    // 2010–2022; 2005/2008 (msvcr80/90) живут в WinSxS — их наличие так не проверить
    dll: /^(msvc[pr]1[0-2]0|vcruntime140(_1)?|msvcp140(_1|_2|_atomic_wait|_codecvt_ids)?|vcomp1[0-4]0|concrt140|mfc1[0-4]0u?)\.dll$/i,
    installer: /^(vc_?redist[\w.-]*|vcredist[\w.-]*)\.exe$/i,
    url: 'https://learn.microsoft.com/cpp/windows/latest-supported-vc-redist',
  },
  {
    id: 'physx',
    name: 'NVIDIA PhysX',
    dll: /^(physxloader|physxcore|physxcooking|physx3_x86|physx3_x64|nxcooking)\.dll$/i,
    installer: /^physx[\w.-]*\.(exe|msi)$/i,
    url: 'https://www.nvidia.com/drivers/physx/physx-9-21-0713-driver/',
  },
]

/** Таблица импорта PE: { x64, dlls } или null для не-PE */
function peImports(file) {
  let fd
  try {
    fd = fs.openSync(file, 'r')
    const size = fs.fstatSync(fd).size
    const read = (pos, len) => {
      const b = Buffer.alloc(len)
      const n = fs.readSync(fd, b, 0, len, pos)
      return n === len ? b : null
    }
    const dos = read(0, 64)
    if (!dos || dos.readUInt16LE(0) !== 0x5a4d) return null
    const pe = dos.readUInt32LE(0x3c)
    const hdr = read(pe, 24)
    if (!hdr || hdr.readUInt32LE(0) !== 0x00004550) return null
    const machine = hdr.readUInt16LE(4)
    const sections = hdr.readUInt16LE(6)
    const optSize = hdr.readUInt16LE(20)
    const opt = read(pe + 24, optSize)
    if (!opt) return null
    const magic = opt.readUInt16LE(0)
    const dirOff = magic === 0x20b ? 112 : magic === 0x10b ? 96 : -1
    if (dirOff < 0 || optSize < dirOff + 16) return null
    const importRva = opt.readUInt32LE(dirOff + 8)
    const secTable = read(pe + 24 + optSize, sections * 40)
    if (!secTable) return null
    const secs = []
    for (let i = 0; i < sections; i++) {
      const o = i * 40
      secs.push({
        va: secTable.readUInt32LE(o + 12),
        vsize: Math.max(secTable.readUInt32LE(o + 8), secTable.readUInt32LE(o + 16)),
        raw: secTable.readUInt32LE(o + 20),
      })
    }
    const toOff = (rva) => {
      const s = secs.find((x) => rva >= x.va && rva < x.va + x.vsize)
      return s ? rva - s.va + s.raw : -1
    }
    const dlls = []
    let desc = toOff(importRva)
    for (let i = 0; importRva && desc > 0 && desc < size && i < 512; i++, desc += 20) {
      const d = read(desc, 20)
      if (!d || d.every((x) => x === 0)) break
      const nameOff = toOff(d.readUInt32LE(12))
      if (nameOff <= 0) continue
      const raw = read(nameOff, Math.min(260, size - nameOff))
      if (!raw) continue
      const end = raw.indexOf(0)
      const name = raw.subarray(0, end < 0 ? raw.length : end).toString('latin1')
      if (/^[\w.+-]+\.dll$/i.test(name)) dlls.push(name.toLowerCase())
    }
    return { x64: machine === 0x8664 || machine === 0xaa64, dlls: [...new Set(dlls)] }
  } catch {
    return null
  } finally {
    if (fd !== undefined) try { fs.closeSync(fd) } catch { /* ignore */ }
  }
}

function systemDirs(x64) {
  const win = process.env.SystemRoot || process.env.windir || 'C:\\Windows'
  // 64-битный лаунчер видит настоящий System32; 32-битные библиотеки лежат в SysWOW64
  const sys = x64 ? path.join(win, 'System32') : (fs.existsSync(path.join(win, 'SysWOW64')) ? path.join(win, 'SysWOW64') : path.join(win, 'System32'))
  const extra = String(process.env.PATH || '').split(';').map((p) => p.trim()).filter(Boolean)
  return [sys, win, ...extra]
}

function findDll(name, dirs) {
  return dirs.some((d) => {
    try { return fs.existsSync(path.join(d, name)) } catch { return false }
  })
}

/** Установщики пакетов внутри папки игры (_CommonRedist, Redist, _Redist…) */
function findInstallers(roots, maxDepth = 4) {
  const found = {}
  const seen = new Set()
  const walk = (dir, depth) => {
    if (depth > maxDepth || seen.has(dir) || seen.size > 4000) return
    seen.add(dir)
    let items
    try { items = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const it of items) {
      const p = path.join(dir, it.name)
      if (it.isDirectory()) walk(p, depth + 1)
      else for (const r of REDISTS) {
        if (!found[r.id] && r.installer.test(it.name)) found[r.id] = p
      }
    }
  }
  for (const root of roots) if (root && fs.existsSync(root)) walk(root, 0)
  return found
}

/**
 * Каких пакетов не хватает игре: [{ id, name, url, dlls, installer }]. Пустой список — всё на месте
 * (или проверить не удалось: тогда запуск идёт как раньше).
 */
function missingRedists(entry) {
  const exe = entry?.exePath
  if (!exe || !fs.existsSync(exe)) return []
  const main = peImports(exe)
  if (!main) return []
  const exeDir = path.dirname(exe)
  const dirs = [exeDir, ...systemDirs(main.x64)]
  // DLL игры рядом с exe тоже тянут библиотеки (обёртка звука, движок)
  const imports = new Set(main.dlls)
  for (const dll of main.dlls) {
    const local = path.join(exeDir, dll)
    if (!fs.existsSync(local)) continue
    for (const d of peImports(local)?.dlls || []) imports.add(d)
  }
  const missing = {}
  for (const dll of imports) {
    const r = REDISTS.find((x) => x.dll.test(dll))
    if (!r || findDll(dll, dirs)) continue
    ;(missing[r.id] = missing[r.id] || { id: r.id, name: r.name, url: r.url, dlls: [] }).dlls.push(dll)
  }
  const list = Object.values(missing)
  if (!list.length) return []
  const installers = findInstallers([entry.installPath, entry.sourcePath])
  for (const m of list) m.installer = installers[m.id] || null
  return list
}

module.exports = { missingRedists, peImports, REDISTS }
