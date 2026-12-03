import { useEffect, useState } from 'react';
import type { Download, InstallProgress } from '../pages/market/types';
import { isAutoInstall, useInstallFlow } from '../context/InstallFlowContext';

export type GameDownloadState =
  | { kind: 'none' }
  | { kind: 'downloading' | 'paused' | 'error'; downloadId: string; percent: number; error?: string; auto: boolean }
  | { kind: 'downloaded'; downloadId: string; name: string }
  | { kind: 'installing'; downloadId: string; percent: number; queued?: boolean };

/**
 * Загрузка и установка игры каталога на этом компьютере: страница игры показывает по нему
 * прогресс на кнопке и не даёт начать загрузку повторно. catalogId — id игры в каталоге
 * (у загрузок — gameId, у установок — catalogId).
 */
export function useGameDownload(catalogId: number): GameDownloadState {
  const electron = (window as any).electron;
  const flow = useInstallFlow();
  const [downloads, setDownloads] = useState<Download[]>([]);
  const [installs, setInstalls] = useState<Record<string, InstallProgress>>({});

  useEffect(() => {
    if (!electron?.torrentList || !catalogId) return;
    let alive = true;
    electron.torrentList().then((l: Download[]) => alive && setDownloads(l || [])).catch(() => {});
    const offDl = electron.onTorrentUpdate?.((l: Download[]) => setDownloads(l || []));
    electron.getInstallStatus?.().then((list: InstallProgress[]) => {
      if (!alive || !Array.isArray(list)) return;
      setInstalls(Object.fromEntries(list.map((p) => [p.gameId, p])));
    }).catch(() => {});
    const offIn = electron.onInstallProgress?.((p: InstallProgress) => {
      setInstalls((prev) => {
        const next = { ...prev };
        if (p.phase === 'idle' || p.phase === 'done') delete next[p.gameId];
        else next[p.gameId] = { ...prev[p.gameId], ...p };
        return next;
      });
    });
    return () => {
      alive = false;
      if (typeof offDl === 'function') offDl();
      if (typeof offIn === 'function') offIn();
    };
  }, [electron, catalogId]);

  if (!catalogId) return { kind: 'none' };
  const mine = downloads.filter((d) => Number(d.gameId) === catalogId);
  // идущая установка: по catalogId события или по id одной из загрузок этой игры
  const inst = Object.values(installs).find((p) => Number(p.catalogId) === catalogId || mine.some((d) => d.id === p.gameId));
  if (inst) return { kind: 'installing', downloadId: inst.gameId, percent: inst.percent, queued: inst.queued };
  const starting = mine.find((d) => flow?.pending.has(d.id));
  if (starting) return { kind: 'installing', downloadId: starting.id, percent: -1 };
  const active = mine.find((d) => d.status === 'downloading') || mine.find((d) => d.status === 'paused') || mine.find((d) => d.status === 'error');
  if (active) {
    return {
      kind: active.status as 'downloading' | 'paused' | 'error',
      downloadId: active.id,
      percent: Math.round((active.progress || 0) * 100),
      error: active.error,
      auto: isAutoInstall(catalogId),
    };
  }
  const done = mine.find((d) => d.status === 'completed');
  if (done) return { kind: 'downloaded', downloadId: done.id, name: done.gameTitle };
  return { kind: 'none' };
}
