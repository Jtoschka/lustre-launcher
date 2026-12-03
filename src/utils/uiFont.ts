// Шрифт интерфейса: пиксельный (Tiny5 + VT323, по умолчанию) или классический (Inter).
// Хранится локально, как уровень эффектов (utils/uiFx): это удобство чтения на конкретном
// устройстве. Атрибут data-ui-font на <html> переключает CSS-переменные шрифтов (uiFont.css);
// изменения в других окнах (чат, оверлей) приходят через событие 'storage'.

export type UiFont = 'pixel' | 'classic';

export const UI_FONT_KEY = 'lustre_ui_font';

export const UI_FONT_OPTIONS: [UiFont, string, string][] = [
  ['pixel', 'Пиксельный', 'Фирменный стиль Lustre: пиксельные заголовки и «терминальные» подписи.'],
  ['classic', 'Классический', 'Обычный гладкий шрифт во всём интерфейсе — легче читать мелкий текст.'],
];

export function getUiFont(): UiFont {
  try { return localStorage.getItem(UI_FONT_KEY) === 'classic' ? 'classic' : 'pixel'; } catch { return 'pixel'; }
}

export function applyUiFont() {
  document.documentElement.dataset.uiFont = getUiFont();
}

export function setUiFont(font: UiFont) {
  try { localStorage.setItem(UI_FONT_KEY, font); } catch { /* ignore */ }
  applyUiFont();
}

/** Вызывается один раз при старте каждого окна */
export function initUiFont() {
  applyUiFont();
  window.addEventListener('storage', (e) => { if (e.key === UI_FONT_KEY) applyUiFont(); });
}
