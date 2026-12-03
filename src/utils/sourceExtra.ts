// Доп. файл источника (русификатор, патч, DLC): лаунчер качает его тем же способом, что и игру
// (торрент, прямая ссылка, Pixeldrain, MEGA, MediaFire, сайт-файлообменник), но не ставит —
// файл появляется в «Загрузках». Без типа ссылка открывается в браузере.

export type SourceExtraKind = '' | 'torrent' | 'direct' | 'pixeldrain' | 'mega' | 'mediafire' | 'browser';

export interface SourceExtra {
  kind?: SourceExtraKind | string;
  title: string;
  description?: string;
  url: string;
  image_url?: string;
}

type Dialogs = { alert: (opts: { title: string; message: string; danger?: boolean }) => Promise<void> };

const isHttp = (u?: string) => !!u && /^https?:\/\//i.test(u);

/** Ссылка подходит под тип: magnet у торрента, http(s) у остальных */
export const extraLinkOk = (e: SourceExtra) => (e.kind === 'torrent' ? /^magnet:\?/i.test(e.url || '') : isHttp(e.url));

/** Подпись кнопки: что произойдёт по клику */
export const extraAction = (e: SourceExtra) => (!e.kind ? 'Открыть' : e.kind === 'browser' ? 'Открыть сайт' : 'Скачать');

/** Скачать доп. файл или открыть его ссылку. true — загрузка добавлена в «Загрузки». */
export async function getSourceExtra(e: SourceExtra, gameTitle: string, dlg: Dialogs): Promise<boolean> {
  const electron = (window as any).electron;
  const kind = e.kind || '';
  const title = `${gameTitle} — ${e.title || 'доп. файл'}`;
  if (!kind || !electron) {
    window.open(e.url, '_blank', 'noopener');
    return false;
  }
  let res: { error?: string } | undefined;
  if (kind === 'torrent') {
    if (!electron.torrentAdd) { window.open(e.url, '_blank', 'noopener'); return false; }
    // gameId 0: это не игра каталога — лаунчер не станет её устанавливать
    res = await electron.torrentAdd({ magnetURI: e.url, gameId: 0, gameTitle: title });
  } else {
    if (!electron.httpDownload) { window.open(e.url, '_blank', 'noopener'); return false; }
    res = await electron.httpDownload({ url: e.url, kind, gameId: 0, gameTitle: title, filename: '' });
  }
  if (res?.error) {
    await dlg.alert({ title: 'Скачивание недоступно', message: res.error, danger: true });
    return false;
  }
  if (kind === 'browser') return false; // файлообменник открылся в окне лаунчера, игрок качает сам
  await dlg.alert({ title: 'Файл скачивается', message: `«${e.title || 'Доп. файл'}» добавлен в «Загрузки». Лаунчер его не устанавливает: когда файл скачается, откройте его папку оттуда.` });
  return true;
}
