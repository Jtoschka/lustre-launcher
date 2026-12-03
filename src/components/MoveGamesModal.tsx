import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { FolderInput, Loader2 } from 'lucide-react';
import { getAppPaths } from '../utils/appPaths';
import { notifyLibraryChanged } from '../utils/libraryEvents';

type MovableGame = { id: string; name: string; installPath: string };
type MoveResult = {
  error?: string;
  moved: { name: string; path: string }[];
  kept: { name: string; reason: string }[];
  failed: { name: string; reason: string }[];
};
type Bridge = {
  gamesMoveList?: () => Promise<{ target: string; games: MovableGame[] }>;
  gamesMoveStart?: () => Promise<MoveResult>;
  onGamesMoveProgress?: (cb: (p: { done: number; total: number; name: string }) => void) => () => void;
};

const SHOWN_NAMES = 6;

/**
 * Игры из прежних папок лаунчера (AppData, прежний диск): предлагаем перенести их в текущую
 * папку игр (по умолчанию C:\Lustre\Games) вместо удаления и повторной установки. Окно стоит на
 * странице библиотеки и показывается при каждом входе в неё, пока в старой папке есть игры.
 * Логика переноса — electron/gameMove.cjs.
 */
export default function MoveGamesModal() {
  const bridge = (window as { electron?: Bridge }).electron;
  const [games, setGames] = useState<MovableGame[]>([]);
  const [target, setTarget] = useState('');
  const [progress, setProgress] = useState<{ done: number; total: number; name: string } | null>(null);
  const [result, setResult] = useState<MoveResult | null>(null);

  useEffect(() => {
    if (!bridge?.gamesMoveList) return;
    let alive = true;
    // пока не выбран диск при первом запуске, там своё окно
    getAppPaths().then((p) => {
      if (!alive || !p?.storageSetupDone) return;
      bridge.gamesMoveList?.().then((r) => {
        if (!alive || !r?.games?.length) return;
        setTarget(r.target);
        setGames(r.games);
      }).catch(() => {});
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!games.length) return null;

  // «Не сейчас» — до следующего входа в библиотеку
  const dismiss = () => {
    setGames([]);
    setResult(null);
  };

  const start = async () => {
    setProgress({ done: 0, total: games.length, name: games[0]?.name || '' });
    const off = bridge?.onGamesMoveProgress?.((p) => setProgress(p));
    try {
      const res = await bridge?.gamesMoveStart?.();
      setResult(res || { moved: [], kept: [], failed: [], error: 'Перенос недоступен' });
      if (res?.moved?.length) notifyLibraryChanged();
    } catch (err: any) {
      setResult({ moved: [], kept: [], failed: [], error: err?.message || 'Не удалось перенести игры' });
    } finally {
      off?.();
      setProgress(null);
    }
  };

  const inProfile = games.some((g) => /[\\/]AppData[\\/]/i.test(g.installPath));
  const shown = games.slice(0, SHOWN_NAMES);
  const more = games.length - shown.length;

  return createPortal(
    <div className="fixed inset-0 z-[190] flex items-center justify-center bg-black/80 p-6 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" aria-labelledby="move-games-title" className="tl-panel w-full max-w-lg p-6">
        <h3 id="move-games-title" className="tl-head flex items-center gap-2 text-[12px] font-bold uppercase tracking-[0.14em] text-white" style={{ textShadow: 'var(--glow-sm)' }}>
          <FolderInput size={15} className="text-accent" /> Перенести игры в новую папку?
        </h3>

        {result ? (
          <>
            <div className="tl-term mt-3 space-y-2 text-[15px] leading-relaxed text-pearl/80">
              {result.error && <p className="text-[#ff5b8a]">{result.error}</p>}
              {result.moved.length > 0 && <p className="text-[var(--green2)]">Перенесено игр: {result.moved.length}. Они уже в {target}.</p>}
              {result.kept.length > 0 && (
                <div>
                  <p>Остались на старом месте:</p>
                  <ul className="mt-1 space-y-0.5 text-pearl/70">{result.kept.map((g) => <li key={g.name}>• {g.name} — {g.reason}</li>)}</ul>
                </div>
              )}
              {result.failed.length > 0 && (
                <div>
                  <p className="text-[#ff5b8a]">Не удалось перенести:</p>
                  <ul className="mt-1 space-y-0.5 text-pearl/70">{result.failed.map((g) => <li key={g.name}>• {g.name} — {g.reason}</li>)}</ul>
                </div>
              )}
            </div>
            <div className="mt-5 flex gap-2">
              <button type="button" onClick={dismiss} className="tl-btn solid flex-1 justify-center">Готово</button>
            </div>
          </>
        ) : (
          <>
            <p className="tl-term mt-2 text-[15px] leading-relaxed text-pearl/75">
              Теперь лаунчер ставит игры в <span className="text-white">{target}</span>, а установленные раньше
              лежат в старой папке{inProfile ? ' — в профиле Windows, где некоторые игры падают, если в имени пользователя русские буквы' : ''}.
              Лаунчер может перенести их сюда: переустанавливать ничего не придётся, сохранения и наигранное
              время останутся.
            </p>
            <p className="tl-term mt-3 border border-amber-300/40 bg-amber-300/5 px-3 py-2 text-[14px] leading-relaxed text-amber-200">
              Если игра плохо работает — вылетает при запуске, зависает или не сохраняет прогресс, — скорее
              всего, дело в старом расположении. Перенесите игры в новую папку.
            </p>
            <ul className="tl-term mt-3 space-y-0.5 text-[14px] text-pearl/80">
              {shown.map((g) => <li key={g.id} className="truncate" title={g.installPath}>• {g.name}</li>)}
              {more > 0 && <li className="text-pearl/60">и ещё {more}</li>}
            </ul>
            {progress && (
              <p className="tl-term mt-3 flex items-center gap-2 text-[14px] text-accent">
                <Loader2 size={13} className="animate-spin shrink-0" />
                <span className="truncate">Переносим {Math.min(progress.done + 1, progress.total)} из {progress.total}{progress.name ? `: ${progress.name}` : ''}</span>
              </p>
            )}
            <p className="mt-2 tl-head text-[10px] uppercase tracking-[0.14em] text-[var(--muted-2)]">
              Перед переносом закройте запущенные игры
            </p>
            <div className="mt-5 flex gap-2">
              <button type="button" onClick={start} disabled={!!progress} className="tl-btn solid flex-1 justify-center">
                {progress ? <Loader2 size={13} className="animate-spin" /> : <FolderInput size={13} />} Перенести
              </button>
              <button type="button" onClick={dismiss} disabled={!!progress} className="tl-btn ghost">Не сейчас</button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
