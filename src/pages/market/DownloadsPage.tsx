import { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download as DownloadIcon } from 'lucide-react';
import { useDialog } from '../../components/Dialogs';
import { launchGameWithChecks } from '../../utils/launchResult';
import type { Download, InstalledGame, InstallProgress } from './types';
import DownloadsSection from './components/downloads/DownloadsSection';
import { formatSpeed } from './constants';
import { useInstallFlow } from '../../context/InstallFlowContext';
import { LIBRARY_CHANGED_EVENT } from '../../utils/libraryEvents';
import { showUninstallResult } from '../../utils/uninstallResult';

export default function DownloadsPage() {
  const navigate = useNavigate();
  const dlg = useDialog();
  const electron = (window as any).electron;
  const [downloads, setDownloads] = useState<Download[]>([]);
  // установка (папка, Защитник, кряк) — общая для лаунчера: её же запускает страница игры
  // и автоустановка после загрузки (context/InstallFlowContext)
  const flow = useInstallFlow();
  const [installed, setInstalled] = useState<InstalledGame[]>([]);
  const [installStates, setInstallStates] = useState<Record<string, { phase: string; percent: number; silent?: boolean; bytes?: number; queued?: boolean }>>({});

  const refreshInstalled = useCallback(() => {
    electron?.installedGames?.().then((list: InstalledGame[]) => {
      if (list) setInstalled(list);
    });
  }, [electron]);

  useEffect(() => {
    electron?.torrentList?.().then((list: Download[]) => {
      if (list) setDownloads(list);
    });
    const offUpdates = electron?.onTorrentUpdate?.((list: Download[]) => setDownloads(list || []));
    refreshInstalled();
    // установки, которые уже идут (страницу могли открыть заново посреди установки)
    electron?.getInstallStatus?.().then((list: InstallProgress[]) => {
      if (!Array.isArray(list) || list.length === 0) return;
      setInstallStates(prev => {
        const next = { ...prev };
        for (const p of list) next[p.gameId] = { phase: p.phase, percent: p.percent, silent: p.silent, bytes: p.bytes };
        return next;
      });
    }).catch(() => {});
    const offInstall = electron?.onInstallProgress?.((p: InstallProgress) => {
      if (p.phase === 'idle') {
        setInstallStates(prev => {
          const next = { ...prev };
          delete next[p.gameId];
          return next;
        });
        return;
      }
      setInstallStates(prev => ({ ...prev, [p.gameId]: { phase: p.phase, percent: p.percent, silent: p.silent, bytes: p.bytes, queued: p.queued } }));
      if (p.phase === 'done') refreshInstalled();
    });
    // отписка при уходе со страницы (раньше обработчики копились при каждом заходе)
    return () => {
      if (typeof offUpdates === 'function') offUpdates();
      if (typeof offInstall === 'function') offInstall();
    };
  }, [electron, refreshInstalled]);

  const pause = (id: string) => electron?.torrentPause?.(id);
  const resume = (id: string) => electron?.torrentResume?.(id);
  const remove = async (id: string) => {
    const ok = await dlg.confirm({
      title: 'Удалить загрузку',
      message: 'Удалить загрузку из списка и стереть скачанные файлы с диска?',
      confirmText: 'Удалить',
      danger: true,
    });
    if (!ok) return;
    await electron?.torrentRemove?.({ id, deleteFiles: true });
    setDownloads(prev => prev.filter(d => d.id !== id));
  };

  const install = (id: string) => {
    const name = downloads.find((d) => d.id === id)?.gameTitle || 'Игра';
    void flow?.install(id, name);
  };
  // установка закончилась (в том числе запущенная со страницы игры) — обновить список установленных
  useEffect(() => {
    window.addEventListener(LIBRARY_CHANGED_EVENT, refreshInstalled);
    return () => window.removeEventListener(LIBRARY_CHANGED_EVENT, refreshInstalled);
  }, [refreshInstalled]);
  // запущенная установка до первых событий прогресса
  const shownInstallStates = useMemo(() => {
    const next = { ...installStates };
    flow?.pending.forEach((id) => { if (!next[id]) next[id] = { phase: 'install', percent: -1 }; });
    return next;
  }, [installStates, flow?.pending]);

  const play = (id: string) => launchGameWithChecks(id, dlg);
  const reveal = (id: string) => electron?.revealGame?.(id);
  const uninstall = async (g: InstalledGame) => {
    const ok = await dlg.confirm({
      title: 'Удалить игру',
      message: `Удалить «${g.name}» и все её файлы?`,
      confirmText: 'Удалить',
      danger: true,
    });
    if (!ok) return;
    const res = await electron?.uninstallGame?.(g.id);
    if (!(await showUninstallResult(res, dlg, g.id, electron))) return;
    setInstalled(prev => prev.filter(x => x.id !== g.id));
  };

  const stats = useMemo(() => {
    const active = downloads.filter(d => d.status === 'downloading');
    return {
      active: active.length,
      paused: downloads.filter(d => d.status === 'paused').length,
      speed: active.reduce((s, d) => s + (d.downloadSpeed || 0), 0),
    };
  }, [downloads]);

  const empty = downloads.length === 0 && installed.length === 0;

  return (
    <div className="max-w-[1240px] mx-auto px-6 pt-8 pb-16 text-left animate-in fade-in duration-500">
      <div className="tl-ticker">
        <span className="live">// DOWNLOADS MODULE</span>
        <span>qbittorrent · http</span>
        <span>· {stats.active > 0 ? 'transfer: on' : 'idle'}</span>
      </div>

      <div className="tl-sec-head mt-1">
        <span className="bar" />
        <h2>ЗАГРУЗКИ</h2>
        <span className="count">// {downloads.length}</span>
        <span className="line" />
        <span className="tag">QUEUE</span>
      </div>

      {/* сводка */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
        {[
          { n: formatSpeed(stats.speed), l: 'общая скорость' },
          { n: String(stats.active), l: 'скачиваются' },
          { n: String(stats.paused), l: 'на паузе' },
          { n: String(installed.length), l: 'установлено игр' },
        ].map(s => (
          <div key={s.l} className="tl-panel tl-stat p-4" style={{ textAlign: 'left' }}>
            <div className="n tl-pixel text-[18px] truncate">{s.n}</div>
            <div className="l">{s.l}</div>
          </div>
        ))}
      </div>

      {empty ? (
        <div className="tl-panel py-20 text-center">
          <DownloadIcon size={36} className="mx-auto mb-3 text-[var(--muted-2)]" />
          <p className="tl-head text-[10px] font-bold uppercase tracking-[0.2em] tl-muted">Нет загрузок и установленных игр</p>
          <button type="button" onClick={() => navigate('/store')} className="tl-btn ghost mt-4">Перейти в магазин</button>
        </div>
      ) : (
        <DownloadsSection
          downloads={downloads}
          installed={installed}
          installStates={shownInstallStates}
          installErrors={flow?.errors || {}}
          onPause={pause}
          onResume={resume}
          onRemove={remove}
          onInstall={install}
          onOpenGame={(gameId) => navigate(`/games/${gameId}`)}
          onPlay={play}
          onReveal={reveal}
          onUninstall={uninstall}
        />
      )}

    </div>
  );
}
