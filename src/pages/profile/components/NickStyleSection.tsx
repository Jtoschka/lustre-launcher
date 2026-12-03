import type { CSSProperties, Dispatch, SetStateAction } from 'react';
import { IconCheck, IconCrown, IconSparkles, IconTypography } from '@tabler/icons-react';
import { useAuth } from '../../../context/AuthContext';
import { useProUpgradeDialog } from '../../../components/ProUpgradeDialog';
import {
  MIN_NICK_LUMINANCE, NICK_PRESETS, formatNickStyle, luminance, parseNickStyle, proNick, type ParsedNickStyle,
} from '../../../utils/proNick';
import type { EditProfileForm } from '../constants';

type Props = {
  displayName: string;
  formData: EditProfileForm;
  setFormData: Dispatch<SetStateAction<EditProfileForm>>;
};

const LABEL = 'tl-head text-[10px] font-bold uppercase tracking-[0.16em] tl-muted flex items-center gap-2 mb-3';

/**
 * Стиль ника подписчика Pro: готовые варианты или свой цвет / градиент из 2–3 цветов, по желанию —
 * переливающийся. Без Pro блок виден, но выбор предлагает подписку.
 */
export default function NickStyleSection({ displayName, formData, setFormData }: Props) {
  const { user } = useAuth();
  const offerPro = useProUpgradeDialog();
  const isPro = user?.profile?.is_pro === true;
  const current = parseNickStyle(formData.nick_style);
  const name = displayName || user?.username || 'Ваш ник';

  const set = (value: string) => {
    if (!isPro) {
      void offerPro({ title: 'Свой цвет ника', message: 'Цвет и градиент ника, в том числе переливающийся, доступны с подпиской Lustre Pro.' });
      return;
    }
    setFormData((f) => ({ ...f, nick_style: value }));
  };
  const setParsed = (p: ParsedNickStyle) => set(formatNickStyle(p));

  // свой вариант: цвета берём из текущего стиля, иначе — из стандартного градиента Pro
  const colors = current.kind === 'grad' ? current.colors : current.kind === 'solid' ? [current.color] : ['#8338EC', '#FF2D8F'];
  const mode: 'solid' | 'grad' = current.kind === 'solid' ? 'solid' : 'grad';
  const anim = current.kind === 'grad' && current.anim;
  const tooDark = colors.some((c) => luminance(c) < MIN_NICK_LUMINANCE);

  const setColor = (i: number, c: string) => {
    const next = [...colors];
    next[i] = c.toUpperCase();
    setParsed(mode === 'solid' ? { kind: 'solid', color: next[0] } : { kind: 'grad', colors: next, anim });
  };

  return (
    <div className="tl-panel p-[22px]">
      <label className={LABEL}>
        <IconTypography size={14} /> Ник
        <span className="ml-auto inline-flex items-center gap-1 text-amber-300"><IconCrown size={12} /> Pro</span>
      </label>

      {/* предпросмотр */}
      <div className="mb-4 border border-[var(--line)] bg-black/30 px-4 py-3">
        <span {...withStyle(proNick({ is_pro: true, nick_style: formData.nick_style }), 'tl-head text-[16px] font-bold uppercase tracking-[0.08em]')}>
          {name}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {NICK_PRESETS.map((p) => {
          const active = (formData.nick_style || '') === p.value;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => set(p.value)}
              className={`relative flex items-center justify-between gap-2 border px-3 py-2 text-left transition-colors ${active ? 'border-accent bg-[rgb(var(--accent-rgb)/.06)]' : 'border-[var(--line)] hover:border-[var(--line-2)]'}`}
            >
              <span {...withStyle(proNick({ is_pro: true, nick_style: p.value }), 'tl-head truncate text-[11px] font-bold uppercase')}>{p.name}</span>
              {active && <IconCheck size={13} className="shrink-0 text-accent" />}
            </button>
          );
        })}
      </div>

      {/* свой цвет или градиент */}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <div className="flex border border-[var(--line)]">
          {(['solid', 'grad'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setParsed(m === 'solid' ? { kind: 'solid', color: colors[0] } : { kind: 'grad', colors: colors.length >= 2 ? colors : [colors[0], '#FF2D8F'], anim: false })}
              className={`tl-head px-3 py-1.5 text-[10px] font-bold uppercase ${mode === m && current.kind !== 'default' ? 'bg-[rgb(var(--accent-rgb)/.15)] text-white' : 'tl-muted hover:text-white'}`}
            >
              {m === 'solid' ? 'Цвет' : 'Градиент'}
            </button>
          ))}
        </div>
        {(mode === 'solid' ? colors.slice(0, 1) : colors).map((c, i) => (
          <input
            key={i}
            type="color"
            value={c.toLowerCase()}
            onChange={(e) => setColor(i, e.target.value)}
            aria-label={`Цвет ${i + 1}`}
            className="h-8 w-10 cursor-pointer border border-[var(--line)] bg-transparent"
          />
        ))}
        {mode === 'grad' && current.kind !== 'default' && (
          <>
            {colors.length < 3 ? (
              <button type="button" onClick={() => setParsed({ kind: 'grad', colors: [...colors, '#FACC15'], anim })} className="tl-btn ghost h-8 px-3 text-[10px]">+ цвет</button>
            ) : (
              <button type="button" onClick={() => setParsed({ kind: 'grad', colors: colors.slice(0, 2), anim })} className="tl-btn ghost h-8 px-3 text-[10px]">− цвет</button>
            )}
            <label className="flex cursor-pointer items-center gap-2 tl-term text-[14px] text-pearl/80">
              <input type="checkbox" checked={anim} onChange={(e) => setParsed({ kind: 'grad', colors, anim: e.target.checked })} />
              <IconSparkles size={13} /> Переливается
            </label>
          </>
        )}
      </div>
      {tooDark && current.kind !== 'default' && (
        <p className="tl-term mt-2 text-[13px] text-amber-300">Слишком тёмный цвет — ник будет плохо виден, и сервер его не сохранит. Выберите цвет светлее.</p>
      )}
    </div>
  );
}

function withStyle(p: { className: string; style?: CSSProperties }, extra: string) {
  return { className: `${extra} ${p.className}`, style: p.style };
}
