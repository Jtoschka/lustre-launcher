// Проверка своей рамки аватара до загрузки — те же правила, что на сервере
// (Lustre_beckend/controllers/frame_check.go): PNG или GIF, квадрат от 256 до 2048 px,
// прозрачная середина (иначе рамка закроет аватар).

export const FRAME_RULES = 'PNG или GIF, квадрат от 256×256 до 2048×2048 px, середина прозрачная';

const MIN = 256;
const MAX = 2048;
const SQUARE_TOLERANCE = 0.02;
const CENTER_PART = 0.4;
const CENTER_TRANSPARENT = 0.6;
const ALPHA_THRESHOLD = 40;

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('decode')); };
    img.src = url;
  });
}

/** Почему файл не годится как рамка; null — годится */
export async function frameFileError(file: File): Promise<string | null> {
  if (file.type !== 'image/png' && file.type !== 'image/gif') return 'Рамка должна быть PNG или GIF с прозрачным центром';
  let img: HTMLImageElement;
  try { img = await loadImage(file); } catch { return 'Не удалось прочитать картинку рамки'; }
  const w = img.naturalWidth, h = img.naturalHeight;
  if (w < MIN || h < MIN) return `Рамка слишком маленькая: ${w}×${h}. Нужно не меньше ${MIN}×${MIN} px`;
  if (w > MAX || h > MAX) return `Рамка слишком большая: ${w}×${h}. Нужно не больше ${MAX}×${MAX} px`;
  if (Math.abs(w - h) / Math.max(w, h) > SQUARE_TOLERANCE) return `Рамка должна быть квадратной: сейчас ${w}×${h}`;

  // прозрачная середина: центральный квадрат 40% стороны, уменьшенный до 48×48 точек
  const part = Math.floor(Math.min(w, h) * CENTER_PART);
  const n = Math.min(48, part);
  const canvas = document.createElement('canvas');
  canvas.width = n;
  canvas.height = n;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null; // проверку середины сделает сервер
  ctx.drawImage(img, (w - part) / 2, (h - part) / 2, part, part, 0, 0, n, n);
  const data = ctx.getImageData(0, 0, n, n).data;
  let clear = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] < ALPHA_THRESHOLD) clear++;
  if (clear / (n * n) < CENTER_TRANSPARENT) return 'Середина рамки должна быть прозрачной — иначе она закроет аватар';
  return null;
}
