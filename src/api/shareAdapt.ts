// Ступени разрешения демонстрации экрана на слабом канале (чистая логика, без WebRTC):
// livekitRoom.ts раз в 2 с снимает статистику отправителя и спрашивает здесь, что делать.
//
// maintain-resolution держит 1280×720 при любой полосе, но на 0.3–1 Мбит/с (типичная отдача
// стримеров по логам SFU) VP8 падает до 2–14 к/с и рассыпается на блоки — зрители видят
// «480p». Замер в Electron 43 (VP8, сцена с панорамой): на 700 кбит/с 720p даёт 14 к/с,
// 960×540 — 30 к/с. Поэтому при нехватке полосы кодируем ступенью ниже (захват не трогаем),
// а когда канал освобождается — возвращаемся. VP9/AV1 не берём: вдвое дороже по CPU
// (у стримера параллельно идёт игра) и на той же полосе роняют кадры сильнее.

export const SHARE_TICK_MS = 2000;
export const SHARE_GRACE_MS = 10_000;   // старт/смена: браузер разгоняет оценку полосы
export const SHARE_DOWN_TICKS = 3;      // ~6 с плохо — ступень ниже
export const SHARE_UP_TICKS = 5;        // ~10 с хорошо — ступень выше
export const SHARE_UP_HOLD_MS = 30_000; // вверх не чаще раза в 30 с после смены (без «пилы»)
const SHARE_BPP = 0.045;                // бит на пиксель при 30 к/с: 720p ≈ 1.2 Мбит/с, 540p ≈ 0.7

export interface SharePreset {
  resolution: { width: number; height: number };
  frameRate: number;
  /** Потолок битрейта демонстрации, бит/с */
  screenBitrate: number;
}

export interface ShareSample {
  fps: number;
  kbps: number;
  /** Оценка доступной отдачи (availableOutgoingBitrate), кбит/с; null — неизвестно */
  availKbps: number | null;
}

export interface ShareAdaptState {
  step: number;
  bad: number;
  good: number;
  startedAt: number;
  changedAt: number;
}

export function newShareAdaptState(now: number): ShareAdaptState {
  return { step: 0, bad: 0, good: 0, startedAt: now, changedAt: now };
}

/** Делители разрешения по ступеням: SD 720→540→360, HD 1080→720→540. */
export function shareScales(p: SharePreset): number[] {
  return p.resolution.height >= 1080 ? [1, 1.5, 2] : [1, 4 / 3, 2];
}

/** Сколько нужно полосы на ступени (кбит/с), чтобы держать кадры без каши. */
export function shareNeedKbps(p: SharePreset, step: number): number {
  const s = shareScales(p)[step];
  const fps = Math.min(30, p.frameRate);
  return ((p.resolution.width / s) * (p.resolution.height / s) * fps * SHARE_BPP) / 1000;
}

/**
 * Решение на очередной тик. Меняет счётчики в state; ступень меняет вызывающий,
 * после успешного setParameters — через commitShareStep.
 */
export function decideShareStep(
  state: ShareAdaptState, s: ShareSample, p: SharePreset, now: number,
): { next: number | null; limited: boolean } {
  const targetFps = Math.min(30, p.frameRate);
  const capKbps = Math.min(p.screenBitrate / 1000, s.availKbps ?? Infinity);
  // Экран без движения шлёт мало кадров — это не нехватка полосы: «голодает» только
  // кодировщик, который выбрал всю доступную полосу и всё равно не держит кадры.
  const starving = s.fps < targetFps * 0.5 && s.kbps >= capKbps * 0.75;
  const congested = s.availKbps != null && s.availKbps < shareNeedKbps(p, state.step) * 0.8;
  const limited = starving || congested;
  const last = shareScales(p).length - 1;
  const settled = now - state.startedAt > SHARE_GRACE_MS && now - state.changedAt > SHARE_GRACE_MS;

  if (limited && state.step < last) {
    state.good = 0;
    if (settled && ++state.bad >= SHARE_DOWN_TICKS) {
      state.bad = 0;
      return { next: state.step + 1, limited };
    }
    return { next: null, limited };
  }
  if (!limited && state.step > 0 && s.availKbps != null && s.availKbps >= shareNeedKbps(p, state.step - 1) * 1.25) {
    state.bad = 0;
    if (++state.good >= SHARE_UP_TICKS && now - state.changedAt > SHARE_UP_HOLD_MS) {
      state.good = 0;
      return { next: state.step - 1, limited };
    }
    return { next: null, limited };
  }
  state.bad = 0;
  state.good = 0;
  return { next: null, limited };
}

export function commitShareStep(state: ShareAdaptState, step: number, now: number) {
  state.step = step;
  state.changedAt = now;
  state.bad = 0;
  state.good = 0;
}
