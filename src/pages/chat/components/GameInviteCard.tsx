import { useEffect, useState } from 'react';
import { Download, Gamepad2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import api from '../../../api';

type GameBrief = { id: number; title: string; cover: string };

// Игры уже показанных приглашений: в ленте одна игра может встречаться много раз
const cache = new Map<number, Promise<GameBrief | null>>();

function loadGame(id: number): Promise<GameBrief | null> {
  let p = cache.get(id);
  if (!p) {
    p = api.get(`/games/${id}`).then(
      (res) => ({ id, title: res.data?.title || '', cover: res.data?.header_image || res.data?.banner_url || '' }),
      () => null,
    );
    cache.set(id, p);
  }
  return p;
}

type Bridge = { overlayOpenInLauncher?: (route: string) => void };

/** Карточка «Приглашение в игру» в ленте чата: обложка и переход на страницу игры в лаунчере. */
export default function GameInviteCard({ gameId, mine }: { gameId: number; mine: boolean }) {
  const [game, setGame] = useState<GameBrief | null | undefined>(undefined);
  const navigate = useNavigate();

  useEffect(() => {
    let alive = true;
    loadGame(gameId).then((g) => { if (alive) setGame(g); });
    return () => { alive = false; };
  }, [gameId]);

  const open = (e: React.MouseEvent, install = false) => {
    e.stopPropagation();
    // ?install=1 — страница игры сама начнёт скачивание (GameActions), игра встанет после загрузки
    const route = `/games/${gameId}${install ? '?install=1' : ''}`;
    // из оверлея и отдельных окон чата/друзей страница игры открывается в главном окне лаунчера
    const bridge = (window as { electron?: Bridge }).electron;
    if (bridge?.overlayOpenInLauncher) bridge.overlayOpenInLauncher(route);
    else navigate(route);
  };

  return (
    <div className="mb-1.5 w-[260px] max-w-full border border-[var(--line-2)] bg-black/30 overflow-hidden">
      {game?.cover ? (
        <img src={game.cover} alt="" className="block w-full aspect-[460/215] object-cover bg-black/40" draggable={false} />
      ) : (
        <div className="w-full aspect-[460/215] flex items-center justify-center bg-[rgb(var(--accent-rgb)/.08)]">
          <Gamepad2 size={28} className="text-[var(--pink)]" />
        </div>
      )}
      <div className="px-2.5 py-2">
        <p className="tl-head text-[9px] font-bold uppercase tracking-[0.16em] text-[var(--pink)]">
          {mine ? 'Вы пригласили в игру' : 'Приглашение в игру'}
        </p>
        <p className="tl-head text-[12px] font-bold uppercase text-white truncate mt-1">
          {game === undefined ? '…' : game?.title || 'Игра недоступна'}
        </p>
        {game && (
          <button type="button" onClick={(e) => open(e)} className="tl-btn !py-1.5 !text-[11px] w-full justify-center mt-2">
            <Gamepad2 size={12} /> {mine ? 'Страница игры' : 'Открыть игру'}
          </button>
        )}
        {game && !mine && (
          <button type="button" onClick={(e) => open(e, true)} className="tl-btn solid !py-1.5 !text-[11px] w-full justify-center mt-1.5">
            <Download size={12} /> Установить и играть
          </button>
        )}
      </div>
    </div>
  );
}
