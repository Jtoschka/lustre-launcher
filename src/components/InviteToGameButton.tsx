import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Gamepad2, Loader2 } from 'lucide-react';
import { sendGameInvite } from '../api/gameInvite';

export type InviteGame = { id: number; name: string };

type Props = {
  friendId: number;
  /** игра, в которую зовём (оверлей — текущая игра). Без неё — выбор из установленных игр */
  game?: InviteGame | null;
  /** вид кнопки: маленькая иконка в строке друга или кнопка в карточке */
  variant?: 'icon' | 'card';
};

type Registry = { catalogId?: number; title?: string; name?: string; installedAt?: number }[];

/** Установленные игры каталога, свежие первыми, без повторов */
async function installedCatalogGames(): Promise<InviteGame[]> {
  const list: Registry = (await (window as any).electron?.installedGames?.().catch(() => [])) || [];
  const seen = new Set<number>();
  const out: InviteGame[] = [];
  for (const g of [...list].sort((a, b) => (b.installedAt ?? 0) - (a.installedAt ?? 0))) {
    const id = g.catalogId ?? 0;
    if (id <= 0 || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name: g.title || g.name || 'Игра' });
  }
  return out;
}

/** «Пригласить в игру»: отправляет другу в чат приглашение с карточкой игры. */
export default function InviteToGameButton({ friendId, game, variant = 'icon' }: Props) {
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState('');
  const [menu, setMenu] = useState<{ x: number; y: number; games: InviteGame[] | null } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (state !== 'sent' && !error) return;
    const t = setTimeout(() => { setState('idle'); setError(''); }, 4000);
    return () => clearTimeout(t);
  }, [state, error]);

  const send = async (g: InviteGame) => {
    setMenu(null);
    setState('sending');
    setError('');
    try {
      await sendGameInvite(friendId, g.id);
      setState('sent');
    } catch (err: any) {
      setState('idle');
      setError(err?.response?.data?.error || 'Не удалось отправить приглашение');
    }
  };

  const onClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (state === 'sending') return;
    if (game) { void send(game); return; }
    const r = btn.current?.getBoundingClientRect();
    setMenu({ x: Math.min(r?.left ?? 0, window.innerWidth - 260), y: (r?.bottom ?? 0) + 4, games: null });
    const games = await installedCatalogGames();
    setMenu((m) => (m ? { ...m, games } : m));
  };

  const label = game ? `Пригласить в «${game.name}»` : 'Пригласить в игру';
  const icon = state === 'sending'
    ? <Loader2 size={14} className="animate-spin" />
    : state === 'sent' ? <Check size={14} className="text-[var(--green2)]" /> : <Gamepad2 size={14} />;
  const title = error || (state === 'sent' ? 'Приглашение отправлено' : label);

  return (
    <>
      {variant === 'icon' ? (
        <button
          ref={btn}
          type="button"
          onClick={onClick}
          title={title}
          aria-label={label}
          className={`shrink-0 flex h-7 w-7 items-center justify-center border transition-colors ${error ? 'border-[#ff5b8a] text-[#ff5b8a]' : 'border-transparent text-[var(--muted-2)] hover:border-[var(--line-2)] hover:text-[var(--pink)]'}`}
        >
          {icon}
        </button>
      ) : (
        <button
          ref={btn}
          type="button"
          onClick={onClick}
          title={title}
          aria-label={label}
          className={`tl-btn ghost ${error ? '!text-[#ff5b8a]' : ''}`}
          style={{ width: 34, padding: 0 }}
        >
          {icon}
        </button>
      )}

      {menu && createPortal(
        <div className="fixed inset-0 z-[200]" onClick={() => setMenu(null)} onContextMenu={(e) => { e.preventDefault(); setMenu(null); }}>
          <div
            className="tl-panel absolute w-[250px] max-h-[320px] overflow-y-auto custom-scrollbar p-1.5"
            style={{ left: Math.max(8, menu.x), top: Math.min(menu.y, window.innerHeight - 120) }}
            onClick={(e) => e.stopPropagation()}
          >
            <p className="tl-head px-2 pt-1 pb-1.5 text-[9px] font-bold uppercase tracking-[0.16em] text-[var(--muted-2)]">Пригласить в игру</p>
            {menu.games === null ? (
              <div className="flex justify-center py-4"><Loader2 size={16} className="animate-spin text-accent" /></div>
            ) : menu.games.length === 0 ? (
              <p className="tl-term px-2 pb-2 text-[14px] tl-muted">Нет установленных игр из каталога</p>
            ) : (
              menu.games.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => void send(g)}
                  className="block w-full text-left px-2 py-1.5 tl-term text-[15px] text-pearl hover:bg-[rgb(var(--accent-rgb)/.12)] hover:text-white truncate"
                >
                  {g.name}
                </button>
              ))
            )}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
