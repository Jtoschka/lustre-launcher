// Ник подписчика Lustre Pro: стандартный градиент или выбранный самим игроком цвет/градиент.
// Стиль хранится на сервере строкой (controllers/pro_style.go):
//   ""                              — стандартный градиент Pro (фиолетовый → розовый)
//   "solid:#RRGGBB"                 — один цвет
//   "grad:#A,#B[,#C][;anim]"        — градиент из 2–3 цветов; ;anim — переливается
import type { CSSProperties } from 'react';
import { PRO_NICK_CLASS } from '../components/ProBadge';

export type NickStyleOwner = { is_pro?: boolean; nick_style?: string } | null | undefined;

export type ParsedNickStyle =
  | { kind: 'default' }
  | { kind: 'solid'; color: string }
  | { kind: 'grad'; colors: string[]; anim: boolean };

const HEX = /^#[0-9A-F]{6}$/i;

export function parseNickStyle(raw?: string): ParsedNickStyle {
  const s = (raw || '').trim();
  if (s.startsWith('solid:')) {
    const color = s.slice(6);
    if (HEX.test(color)) return { kind: 'solid', color };
  }
  if (s.startsWith('grad:')) {
    const [body, flag] = s.slice(5).split(';');
    const colors = body.split(',').filter((c) => HEX.test(c));
    if (colors.length >= 2 && colors.length <= 3) return { kind: 'grad', colors, anim: flag === 'anim' };
  }
  return { kind: 'default' };
}

export function formatNickStyle(p: ParsedNickStyle): string {
  if (p.kind === 'solid') return `solid:${p.color.toUpperCase()}`;
  if (p.kind === 'grad') return `grad:${p.colors.map((c) => c.toUpperCase()).join(',')}${p.anim ? ';anim' : ''}`;
  return '';
}

/**
 * Класс и стиль для ника: у подписчика Pro — его оформление, у остальных — fallback.
 * Пример: <span {...proNick(profile, 'text-white')}>{name}</span>
 */
export function proNick(owner: NickStyleOwner, fallback = ''): { className: string; style?: CSSProperties } {
  if (!owner?.is_pro) return { className: fallback };
  const st = parseNickStyle(owner.nick_style);
  if (st.kind === 'solid') return { className: '', style: { color: st.color } };
  if (st.kind === 'grad') {
    // для переливания градиент повторяется, чтобы сдвиг фона шёл без скачка
    const stops = st.anim ? [...st.colors, ...st.colors, st.colors[0]] : st.colors;
    return {
      className: `bg-clip-text text-transparent${st.anim ? ' pro-nick-anim' : ''}`,
      style: { backgroundImage: `linear-gradient(90deg, ${stops.join(', ')})` },
    };
  }
  return { className: PRO_NICK_CLASS };
}

/** Готовые варианты для выбора в настройках профиля */
export const NICK_PRESETS: { id: string; name: string; value: string }[] = [
  { id: 'default', name: 'Lustre Pro', value: '' },
  { id: 'gold', name: 'Золото', value: 'grad:#FACC15,#FEF08A,#F59E0B;anim' },
  { id: 'ice', name: 'Лёд', value: 'grad:#22D3EE,#E0F2FE,#3B82F6' },
  { id: 'toxic', name: 'Токсик', value: 'grad:#A3E635,#22C55E' },
  { id: 'sunset', name: 'Закат', value: 'grad:#FB7185,#F97316,#FACC15' },
  { id: 'aurora', name: 'Сияние', value: 'grad:#22D3EE,#A855F7,#22C55E;anim' },
  { id: 'blood', name: 'Кровь', value: 'grad:#F43F5E,#FF8A8A' },
  { id: 'white', name: 'Белый', value: 'solid:#FFFFFF' },
];

/** Яркость цвета #RRGGBB по WCAG: слишком тёмный ник не читается (сервер требует ≥ 0.06) */
export function luminance(hex: string): number {
  const ch = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * ch(1) + 0.7152 * ch(3) + 0.0722 * ch(5);
}
export const MIN_NICK_LUMINANCE = 0.06;
