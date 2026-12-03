// sysMonitor.cjs — системный монитор для Pro-оверлея: загрузка процессора, память и, если есть
// видеокарта NVIDIA, её загрузка, память и температура (через nvidia-smi из драйвера).
// У AMD/Intel без сторонних утилит температуры и загрузки GPU не достать — эти поля пустые.
// FPS самой игры так не узнать: для этого нужен перехват рендера, как у Steam/RTSS.

const os = require('node:os')
const fs = require('node:fs')
const path = require('node:path')
const { execFile } = require('node:child_process')

let prevCpu = null
let nvidiaSmi // undefined — ещё не искали, null — нет
let lastGpu = null
let gpuBusy = false
let gpuAt = 0

function cpuTimes() {
  let idle = 0, total = 0
  for (const c of os.cpus()) {
    for (const v of Object.values(c.times)) total += v
    idle += c.times.idle
  }
  return { idle, total }
}

/** Загрузка CPU, % с прошлого вызова (первый вызов — 0) */
function cpuPercent() {
  const now = cpuTimes()
  let pct = 0
  if (prevCpu) {
    const dt = now.total - prevCpu.total
    const di = now.idle - prevCpu.idle
    pct = dt > 0 ? Math.round(100 * (1 - di / dt)) : 0
  }
  prevCpu = now
  return Math.max(0, Math.min(100, pct))
}

function findNvidiaSmi() {
  if (nvidiaSmi !== undefined) return nvidiaSmi
  const candidates = [
    path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'nvidia-smi.exe'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'NVIDIA Corporation', 'NVSMI', 'nvidia-smi.exe'),
  ]
  nvidiaSmi = candidates.find((p) => { try { return fs.statSync(p).isFile() } catch { return false } }) || null
  return nvidiaSmi
}

// nvidia-smi отвечает ~100–300 мс: опрашиваем в фоне не чаще раза в 2 с и отдаём последний ответ
function refreshGpu() {
  const exe = findNvidiaSmi()
  if (!exe || gpuBusy || Date.now() - gpuAt < 2000) return
  gpuBusy = true
  execFile(exe, ['--query-gpu=name,utilization.gpu,temperature.gpu,memory.used,memory.total', '--format=csv,noheader,nounits'],
    { windowsHide: true, timeout: 4000 }, (err, stdout) => {
      gpuBusy = false
      gpuAt = Date.now()
      if (err) return
      const line = String(stdout).split(/\r?\n/).find(Boolean)
      if (!line) return
      const [name, util, temp, memUsed, memTotal] = line.split(',').map((s) => s.trim())
      lastGpu = {
        name,
        load: Number(util) || 0,
        temp: Number(temp) || 0,
        memUsedMb: Number(memUsed) || 0,
        memTotalMb: Number(memTotal) || 0,
      }
    })
}

/** Текущий снимок: { cpu, cpuName, ramUsedMb, ramTotalMb, gpu|null } */
function sample() {
  refreshGpu()
  const total = os.totalmem(), free = os.freemem()
  return {
    cpu: cpuPercent(),
    cpuName: (os.cpus()[0]?.model || '').replace(/\s+/g, ' ').trim(),
    ramUsedMb: Math.round((total - free) / 1048576),
    ramTotalMb: Math.round(total / 1048576),
    gpu: lastGpu,
    at: Date.now(),
  }
}

module.exports = { sample }
