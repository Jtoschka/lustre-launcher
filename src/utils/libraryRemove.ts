// Удаление игры из библиотеки аккаунта. Если игра установлена на этом компьютере, её файлы
// удаляются вместе с ней: раньше игра пропадала из библиотеки, а папка оставалась на диске,
// и найти её потом было негде.
import api from '../api';
import { reportDownload } from '../api/downloadStats';
import { showUninstallResult, uninstallFailed } from './uninstallResult';
import { notifyLibraryChanged } from './libraryEvents';

type Dialogs = {
  confirm: (opts: { title: string; message: string; confirmText?: string; cancelText?: string; danger?: boolean }) => Promise<boolean>;
  alert: (opts: { title: string; message: string }) => Promise<void>;
};

/** Удалить игру из библиотеки (и с компьютера, если установлена). true — удалена. */
export async function removeGameFromLibrary(
  gameId: number,
  title: string,
  /** установленная копия на этом компьютере (id в реестре лаунчера), если есть */
  installed: { id: string } | null | undefined,
  dlg: Dialogs,
): Promise<boolean> {
  const electron = (window as any).electron;
  const ok = await dlg.confirm({
    title: 'Удалить из библиотеки',
    message: installed
      ? `Удалить «${title}» из библиотеки и с компьютера? Все файлы игры будут удалены.`
      : `Удалить «${title}» из библиотеки?`,
    confirmText: 'Удалить',
    danger: true,
  });
  if (!ok) return false;

  if (installed && electron?.uninstallGame) {
    const res = await electron.uninstallGame(installed.id);
    if (!res?.error && !uninstallFailed(res)) reportDownload(gameId, 'uninstalled');
    // файлы заняты — игра остаётся и на диске, и в библиотеке, чтобы её можно было удалить ещё раз
    if (!(await showUninstallResult(res, dlg, installed.id, electron))) return false;
  }

  try {
    await api.post('/library/remove', { game_id: gameId });
  } catch (err: any) {
    await dlg.alert({ title: 'Не удалось удалить из библиотеки', message: err?.response?.data?.error || 'Ошибка сервера' });
    return false;
  }
  notifyLibraryChanged();
  return true;
}
