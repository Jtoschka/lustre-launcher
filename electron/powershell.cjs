// powershell.cjs — запуск короткого скрипта PowerShell из main-процесса (без окна).
// Возвращает stdout без пробелов по краям или пустую строку при ошибке/таймауте.
const { execFile } = require('node:child_process')

function runPs(script, timeout = 15000) {
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout }, (err, stdout) => {
      resolve(err ? '' : String(stdout || '').trim())
    })
  })
}

module.exports = { runPs }
