import { useEffect, useState } from 'react';
import { useTransparentBackground } from './OverlayPage';
import type { SysSample } from './ProOverlayPanels';

/**
 * Счётчик системы в углу экрана во время игры (Pro-оверлей): маленькое прозрачное окно,
 * клики проходят насквозь. Данные раз в 2 с присылает main-процесс (electron/overlay.cjs → syncHud).
 */
export default function OverlayHudPage() {
  const [s, setS] = useState<SysSample | null>(null);
  useTransparentBackground();
  useEffect(() => (window as any).electron?.onOverlaySys?.((v: SysSample) => setS(v)), []);
  if (!s) return null;
  const ram = Math.round((s.ramUsedMb / Math.max(1, s.ramTotalMb)) * 100);
  const row = (label: string, value: string, warn: boolean) => (
    <div className="flex items-center justify-between gap-3">
      <span className="text-pearl/60">{label}</span>
      <span className={`tabular-nums font-bold ${warn ? 'text-amber-300' : 'text-white'}`}>{value}</span>
    </div>
  );
  return (
    <div className="fixed inset-0 p-1">
      <div className="tl-term rounded-sm border border-white/10 px-3 py-1.5 text-[13px] leading-[1.35]" style={{ background: 'rgba(5,3,10,.62)' }}>
        {row('CPU', `${s.cpu}%`, s.cpu >= 90)}
        {s.gpu && row('GPU', `${s.gpu.load}% · ${s.gpu.temp}°C`, s.gpu.load >= 95 || s.gpu.temp >= 85)}
        {row('RAM', `${(s.ramUsedMb / 1024).toFixed(1)} ГБ · ${ram}%`, ram >= 90)}
      </div>
    </div>
  );
}
