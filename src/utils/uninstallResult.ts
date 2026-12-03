// Результат удаления игры (uninstall-game) — общие окна для всех мест, откуда игру удаляют:
// страница загрузок, страница игры, офлайн-библиотека, хранилище в настройках.

type Dialogs = {
  confirm: (opts: { title: string; message: string; confirmText?: string; cancelText?: string; danger?: boolean }) => Promise<boolean>;
  alert: (opts: { title: string; message: string }) => Promise<void>;
};

export type UninstallResult = {
  ok?: boolean;
  error?: string;
  code?: string;
  path?: string;
  keptFiles?: boolean;
  uninstallEntryLeft?: boolean;
};

type Electron = { revealGame?: (id: string) => unknown } | undefined;

/** Папку игры не удалось стереть: игра осталась в библиотеке */
export const uninstallFailed = (res: UninstallResult | undefined) => res?.error === 'files-busy';

/** Показать итог удаления. Возвращает true, если игра убрана из библиотеки. */
export async function showUninstallResult(res: UninstallResult | undefined, dlg: Dialogs, gameId?: string, electron?: Electron): Promise<boolean> {
  if (uninstallFailed(res)) {
    const open = await dlg.confirm({
      title: 'Игра не удалена',
      message: `Не удалось стереть файлы в ${res?.path}: часть из них занята. Закройте игру и окна Проводника с этой папкой и удалите игру ещё раз.`,
      confirmText: 'Открыть папку',
      cancelText: 'Закрыть',
    });
    if (open && gameId) electron?.revealGame?.(gameId);
    return false;
  }
  if (res?.error) {
    await dlg.alert({ title: 'Игра не удалена', message: res.error });
    return false;
  }
  if (res?.keptFiles) {
    await dlg.alert({ title: 'Игра убрана из библиотеки', message: `Игра была установлена своим установщиком, поэтому её файлы остались в ${res.path}. Удалите их её деинсталлятором или вручную.` });
  } else if (res?.uninstallEntryLeft) {
    await dlg.alert({ title: 'Игра удалена', message: 'Файлы игры удалены, но запись в «Установленных приложениях» Windows осталась: не хватило прав администратора. Её можно убрать в «Параметры → Приложения» или удалить игру ещё раз и разрешить запрос прав.' });
  }
  return true;
}
