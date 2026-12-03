import { IconUserPlus } from '@tabler/icons-react';

/** Призыв вступить в сообщество: публиковать, отвечать и заходить в каналы могут только участники */
export default function JoinPrompt({ text, onJoin, busy, boxed = false }: { text: string; onJoin: () => void; busy?: boolean; boxed?: boolean }) {
  const button = (
    <button type="button" onClick={onJoin} disabled={busy} className="tl-btn solid disabled:opacity-50">
      <IconUserPlus size={14} /> {busy ? 'Вступаем…' : 'Вступить'}
    </button>
  );
  if (!boxed) return <div className="flex flex-wrap items-center gap-3">{button}<span className="tl-term tl-muted text-[15px]">{text}</span></div>;
  return (
    <div className="tl-panel flex min-h-[140px] flex-col items-center justify-center gap-3 p-4 text-center">
      <p className="tl-head tl-muted text-[10px] font-bold uppercase tracking-[.16em]">{text}</p>
      {button}
    </div>
  );
}
