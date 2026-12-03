import type { ReactNode } from 'react';
import { Loader2, PackageOpen, Pause, AlertTriangle } from 'lucide-react';
import type { GameDownloadState } from '../hooks/useGameDownload';
import { useInstallFlow } from '../context/InstallFlowContext';

type Props = {
  state: GameDownloadState;
  /** Загрузки ещё нет: кнопка начинает её (выбор источника и т. п. — у страницы) */
  idleLabel: ReactNode;
  onStart: () => void;
  /** Загрузка добавляется (резолв ссылок, запрос к qBittorrent) */
  starting?: boolean;
  onOpenDownloads: () => void;
  className?: string;
};

/**
 * Кнопка «Скачать / Установить» на странице игры. Пока игра качается или ставится — неактивна
 * и показывает прогресс (повторно начать загрузку нельзя); докачанную игру ставит сразу отсюда.
 */
export default function GameInstallButton({ state, idleLabel, onStart, starting, onOpenDownloads, className = 'tl-btn solid block w-full justify-center' }: Props) {
  const flow = useInstallFlow();
  const error = 'downloadId' in state ? flow?.errors[state.downloadId] : '';

  const progressBtn = (label: ReactNode, percent: number | null, icon: ReactNode) => (
    <button type="button" disabled className={`${className} relative overflow-hidden disabled:opacity-100 cursor-default`}>
      {percent !== null && percent >= 0 && (
        <span className="absolute inset-y-0 left-0 bg-white/15 transition-[width] duration-500" style={{ width: `${Math.min(100, percent)}%` }} aria-hidden="true" />
      )}
      <span className="relative flex items-center justify-center gap-2">{icon}{label}</span>
    </button>
  );

  let main: ReactNode;
  switch (state.kind) {
    case 'downloading':
      main = progressBtn(`Загрузка ${state.percent}%`, state.percent, <Loader2 size={14} className="animate-spin" />);
      break;
    case 'paused':
      main = progressBtn(`На паузе — ${state.percent}%`, state.percent, <Pause size={14} />);
      break;
    case 'error':
      main = progressBtn('Ошибка загрузки', null, <AlertTriangle size={14} />);
      break;
    case 'installing':
      main = progressBtn(
        state.queued ? 'В очереди на установку' : state.percent >= 0 ? `Установка ${Math.round(state.percent)}%` : 'Установка…',
        state.percent,
        <Loader2 size={14} className="animate-spin" />,
      );
      break;
    case 'downloaded':
      main = (
        <button type="button" onClick={() => void flow?.install(state.downloadId, state.name)} disabled={!flow} className={className}>
          <PackageOpen size={14} /> Установить
        </button>
      );
      break;
    default:
      main = (
        <button type="button" onClick={onStart} disabled={starting} className={`${className} disabled:opacity-50`}>
          {starting ? <><Loader2 size={14} className="animate-spin" /> Добавление…</> : idleLabel}
        </button>
      );
  }

  const showLink = state.kind === 'downloading' || state.kind === 'paused' || state.kind === 'error';
  return (
    <div className="space-y-1.5">
      {main}
      {state.kind === 'downloading' && state.auto && (
        <p className="tl-term text-center text-[13px] tl-muted">Игра установится сама, когда загрузка закончится</p>
      )}
      {(state.kind === 'error' && state.error) && <p className="tl-term text-[13px] text-[#ff5b8a]">{state.error}</p>}
      {error && <p className="tl-term text-[13px] text-[#ff5b8a]">{error}</p>}
      {showLink && (
        <button type="button" onClick={onOpenDownloads} className="tl-term block w-full text-center text-[13px] tl-muted hover:text-accent">
          Открыть «Загрузки»
        </button>
      )}
    </div>
  );
}
