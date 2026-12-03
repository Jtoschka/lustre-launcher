// keyHook.cjs — общий низкоуровневый перехват клавиш и кнопок мыши (uiohook) для main-процесса.
//
// Хук в процессе один (uIOhook — синглтон). Раньше его запускала и останавливала только рация, и
// второй потребитель (клавиша скриншота) ломался бы, как только рацию выключат. Теперь хук работает,
// пока он нужен хотя бы одному потребителю, и останавливается, когда не нужен никому.
// Каждый потребитель сам отбирает свои клавиши; остальной ввод никуда не передаётся.
let api = null
let loadFailed = false
let running = false
const users = new Map() // имя → { keydown, keyup, mousedown, mouseup }

function load() {
  if (api || loadFailed) return api
  try {
    const mod = require('uiohook-napi')
    api = mod.uIOhook ? mod : mod.default
    for (const ev of ['keydown', 'keyup', 'mousedown', 'mouseup']) {
      api.uIOhook.on(ev, (e) => {
        for (const h of users.values()) {
          if (typeof h[ev] === 'function') { try { h[ev](e) } catch (err) { console.error('[keyHook]', ev, err) } }
        }
      })
    }
  } catch (e) {
    console.error('[keyHook] uiohook unavailable:', e?.message || e)
    api = null
    loadFailed = true
  }
  return api
}

/** Коды клавиш uiohook (UiohookKey) или null, если хук недоступен */
function keys() {
  return load()?.UiohookKey || null
}

/** Подписать потребителя name; хук запускается при первом. false — хук недоступен. */
function acquire(name, handlers) {
  const a = load()
  if (!a) return false
  users.set(name, handlers || {})
  if (!running) {
    try {
      a.uIOhook.start()
      running = true
    } catch (e) {
      users.delete(name)
      console.error('[keyHook] start failed:', e)
      return false
    }
  }
  return true
}

/** Отписать потребителя name; хук останавливается, когда не осталось никого */
function release(name) {
  users.delete(name)
  if (running && users.size === 0) {
    try { api.uIOhook.stop() } catch { /* уже остановлен */ }
    running = false
  }
}

/** Выход из лаунчера */
function stopAll() {
  users.clear()
  if (running) {
    try { api.uIOhook.stop() } catch { /* ignore */ }
    running = false
  }
}

module.exports = { keys, acquire, release, stopAll }
