// Окно лаунчера без фокуса. Chromium притормаживает только скрытые и свёрнутые окна, а окно,
// которое видно на экране за другой программой, продолжает рисовать анимации с частотой
// монитора: бегущие строки, пульсации, фоновое видео с размытием. Видеокарта занята, и в
// играх и других программах падает FPS.
//
// Пока у окна нет фокуса: CSS-анимации стоят на паузе (index.css, :root[data-app-idle]),
// декоративные видео (зацикленные и без звука: фон лаунчера, обложки магазина) остановлены.
// Видео со звуком и видео звонков не трогаем: их могут смотреть на втором мониторе.

let paused: HTMLVideoElement[] = [];

const decorative = (v: HTMLVideoElement) => v.loop && v.muted && !v.paused && !v.dataset.keepPlaying;

function setIdle(idle: boolean) {
  const root = document.documentElement;
  if (idle === (root.dataset.appIdle === '1')) return;
  if (idle) {
    root.dataset.appIdle = '1';
    paused = [...document.querySelectorAll('video')].filter(decorative);
    for (const v of paused) v.pause();
  } else {
    delete root.dataset.appIdle;
    for (const v of paused) if (v.isConnected) v.play().catch(() => {});
    paused = [];
  }
}

/** Включить экономию для окна без фокуса. Окно уведомлений оверлея фокуса не получает — ему не нужно. */
export function initWindowIdle() {
  if (/^#?\/overlay-toasts/.test(window.location.hash) || window.location.pathname.startsWith('/overlay-toasts')) return;
  const sync = () => setIdle(!document.hasFocus());
  window.addEventListener('blur', sync);
  window.addEventListener('focus', sync);
  document.addEventListener('visibilitychange', sync);
  // видео, начавшее играть уже без фокуса (сменилась страница), тоже ставим на паузу
  document.addEventListener('play', (e) => {
    const v = e.target;
    if (document.documentElement.dataset.appIdle === '1' && v instanceof HTMLVideoElement && decorative(v)) {
      v.pause();
      paused.push(v);
    }
  }, true);
  sync();
}
