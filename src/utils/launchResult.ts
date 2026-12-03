// Результат запуска игры (launch-game): раньше ошибки только писались в консоль, и игрок видел
// системное окно Windows вроде «не обнаружила steam_api.dll» без объяснений. Здесь — понятные окна.

type Dialogs = {
  confirm: (opts: { title?: string; message: string; confirmText?: string; cancelText?: string; danger?: boolean }) => Promise<boolean>;
  alert: (opts: { title?: string; message: string }) => Promise<void>;
};

export type DefenderRemoval = { file: string; threat: string; at: string };
/** Пакет Windows, без которого игра не запустится (см. electron/missingDlls.cjs) */
export type MissingRedist = { id: string; name: string; url: string; dlls: string[]; installer: string | null };
export type LaunchResult = {
  ok?: boolean; error?: string; defenderRemoved?: DefenderRemoval[]; gameName?: string; missingRedists?: MissingRedist[];
} | null | undefined;

const electron = () => (window as any).electron;

const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
};

/**
 * Разобрать ответ запуска. true — игра запущена.
 * Если Защитник убрал файлы игры — объясняем и предлагаем открыть журнал защиты или запустить как есть.
 */
export async function handleLaunchResult(res: LaunchResult, dlg: Dialogs): Promise<boolean> {
  if (res?.defenderRemoved?.length) {
    const list = res.defenderRemoved
      .slice(0, 5)
      .map((r) => `• ${r.file}${r.threat ? ` — ${r.threat}` : ''}${r.at ? ` (${when(r.at)})` : ''}`)
      .join('\n');
    const crack = res.defenderRemoved.some((r) => /steam_api|hacktool|crack/i.test(`${r.file} ${r.threat}`));
    const open = await dlg.confirm({
      title: 'Защитник Windows удалил файлы игры',
      message:
        `Из папки «${res.gameName || 'игры'}» Защитник Windows убрал в карантин:\n${list}\n\n` +
        (crack
          ? 'Обычно это кряк (HackTool — «инструмент взлома»): без него игра не запустится и покажет ошибку о пропавшем файле. '
          : 'Без этих файлов игра, скорее всего, не запустится. ') +
        'Если вы доверяете раздаче, откройте «Журнал защиты», найдите эти файлы и выберите «Действия → Восстановить» — ' +
        'Защитник запомнит их, остальная защита продолжит работать. Если не доверяете — удалите игру и выберите другой источник.',
      confirmText: 'Открыть журнал защиты',
      cancelText: 'Закрыть',
    });
    if (open) {
      await electron()?.openDefenderHistory?.();
      // после восстановления игрок нажмёт «Играть» снова — проверка пройдёт сама
    }
    return false;
  }
  if (res?.error) {
    await dlg.alert({ title: 'Не удалось запустить игру', message: res.error });
    return false;
  }
  return !!res?.ok || !res;
}

/** Отчёт Windows о сбое (событие 1000 «Application Error»), см. electron/gameCrash.cjs */
export type CrashInfo = {
  app: string;
  appVersion: string;
  module: string;
  moduleVersion: string;
  code: string;
  hint: string;
  offset: string;
  appPath: string;
  modulePath: string;
  at: string;
};

export type QuickExitInfo = {
  id: string;
  name: string;
  seconds: number;
  exe?: string;
  log?: { file: string; lines: string[] } | null;
  crash?: CrashInfo | null;
};

const playedFor = (s: number) => (s < 90 ? `${s} с` : s < 5400 ? `${Math.round(s / 60)} мин` : `${(s / 3600).toFixed(1)} ч`);

/** Текст для поддержки: всё, что лаунчер узнал о сбое */
function crashReportText(info: QuickExitInfo): string {
  const c = info.crash!;
  return [
    `Игра: ${info.name}`,
    `Время игры до сбоя: ${playedFor(info.seconds)}`,
    `Сбойное приложение: ${c.app}, версия ${c.appVersion || '—'}`,
    `Сбойный модуль: ${c.module}, версия ${c.moduleVersion || '—'}`,
    `Код исключения: ${c.code}${c.hint ? ` (${c.hint})` : ''}`,
    `Смещение: ${c.offset}`,
    `Путь к приложению: ${c.appPath}`,
    ...(c.modulePath && c.modulePath !== c.appPath ? [`Путь к модулю: ${c.modulePath}`] : []),
    ...(info.log?.lines.length ? [`Журнал игры (${info.log.file}):`, ...info.log.lines.map((l) => `  ${l}`)] : []),
  ].join('\n');
}

/** Игра аварийно завершилась: Windows записала отчёт о сбое — показываем его и даём скопировать */
async function showCrash(info: QuickExitInfo, dlg: Dialogs): Promise<void> {
  const c = info.crash!;
  const sameModule = c.module.toLowerCase() === c.app.toLowerCase();
  const parts: string[] = [
    `«${info.name || 'Игра'}» аварийно завершилась через ${playedFor(info.seconds)} после запуска. Windows записала отчёт о сбое:`,
    [
      `• Сбойный модуль: ${c.module}${c.moduleVersion ? ` (версия ${c.moduleVersion})` : ''}`,
      `• Код ошибки: ${c.code}${c.hint ? ` — ${c.hint}` : ''}`,
      ...(sameModule ? [] : [`• Файл игры: ${c.app}${c.appVersion ? ` (версия ${c.appVersion})` : ''}`]),
    ].join('\n'),
  ];
  parts.push(sameModule
    ? 'Сбой произошёл в самом файле игры, а не в сторонней программе или библиотеке. Чаще всего так бывает из-за ' +
      'повреждённых или разных по версии файлов игры: проверьте файлы (если в раздаче есть проверка MD5/SFV) или переустановите игру.'
    : `Сбой произошёл в ${c.module}. Если это DLL мода, оверлея или драйвера — попробуйте без неё или обновите её.`);
  parts.push('Если не получается — нажмите «Скопировать отчёт» и отправьте его в поддержку.');
  const copy = await dlg.confirm({
    title: 'Игра аварийно завершилась',
    message: parts.join('\n\n'),
    confirmText: 'Скопировать отчёт',
    cancelText: 'Закрыть',
  });
  if (copy) {
    try { await navigator.clipboard.writeText(crashReportText(info)); } catch { /* буфер недоступен */ }
  }
}

/**
 * Игра, запущенная кнопкой «Играть», закрылась: аварийно (есть отчёт Windows о сбое) или через
 * несколько секунд после запуска. Раньше лаунчер молчал, и игрок не понимал, что произошло.
 */
export async function showQuickExit(info: QuickExitInfo, dlg: Dialogs): Promise<void> {
  if (info.crash) return showCrash(info, dlg);
  const name = info.name || 'Игра';
  const parts: string[] = [`«${name}» закрылась через ${info.seconds} с после запуска — похоже, игра не смогла стартовать.`];
  const lines = info.log?.lines || [];
  if (lines.length) {
    parts.push(`Игра записала в журнал (${info.log!.file}):\n${lines.map((l) => `• ${l}`).join('\n')}`);
  }
  // «Заблокирована загрузка файла …dll» — игра сама отказалась загружать файл из своей папки
  const blockedDll = lines.find((l) => /(заблокир|blocked)/i.test(l) && /\.dll/i.test(l));
  if (blockedDll) {
    const dll = /([^\\/"'\s]+\.dll)/i.exec(blockedDll)?.[1] || 'DLL';
    parts.push(
      `Игра сама запретила загрузку файла ${dll} из своей папки. Этот файл положила раздача, а не Lustre, ` +
      'и с ним эта версия игры не запускается. Помогает установка игры из другого источника.',
    );
  } else {
    parts.push(
      'Что можно попробовать: установить DirectX и Visual C++ (часто лежат в папке игры, в _Redist или CommonRedist), ' +
      'обновить драйвер видеокарты, переустановить игру или выбрать другой источник.',
    );
  }
  parts.push('Не помогло — напишите в поддержку и приложите этот текст.');
  const open = await dlg.confirm({
    title: 'Игра закрылась сразу после запуска',
    message: parts.join('\n\n'),
    confirmText: 'Открыть папку игры',
    cancelText: 'Закрыть',
  });
  if (open) await electron()?.revealGame?.(info.id);
}

/** Запустить игру и показать понятное окно, если не вышло. true — запущена. */
export async function launchGameWithChecks(
  id: string, dlg: Dialogs, opts: { skipRedistCheck?: boolean; triedInstaller?: boolean } = {},
): Promise<boolean> {
  const res = (await electron()?.launchGame?.(id, { skipRedistCheck: !!opts.skipRedistCheck })) as LaunchResult;
  if (res?.missingRedists?.length) return handleMissingRedists(id, res, dlg, !!opts.triedInstaller);
  return handleLaunchResult(res, dlg);
}

// Игре не хватает OpenAL / DirectX / Visual C++: Windows показала бы «Система не обнаружила
// OpenAL32.dll». Ставим пакет установщиком из папки игры, а если его там нет — ведём на
// официальную страницу загрузки. «Запустить всё равно» — на случай, если библиотека есть,
// но лаунчер её не нашёл.
async function handleMissingRedists(id: string, res: NonNullable<LaunchResult>, dlg: Dialogs, triedInstaller: boolean): Promise<boolean> {
  const m = res.missingRedists![0];
  const dlls = m.dlls.map((d) => d.replace(/^./, (c) => c.toUpperCase())).join(', ');
  const game = res.gameName || 'Игра';
  if (m.installer && !triedInstaller) {
    const install = await dlg.confirm({
      title: `Нужен ${m.name}`,
      message: `«${game}» не запустится без ${m.name}: Windows не найдёт ${dlls}. ` +
        `Установщик ${m.name} есть в папке игры — лаунчер запустит его, а после установки сразу откроет игру.`,
      confirmText: `Установить ${m.name}`,
      cancelText: 'Запустить всё равно',
    });
    if (!install) return launchGameWithChecks(id, dlg, { skipRedistCheck: true });
    const run = await electron()?.runRedist?.(id, m.installer);
    if (run?.error) {
      await dlg.alert({ title: `Не удалось установить ${m.name}`, message: run.error });
      return false;
    }
    // ещё раз проверяем: если установка не помогла — предложим страницу загрузки
    return launchGameWithChecks(id, dlg, { triedInstaller: true });
  }
  const open = await dlg.confirm({
    title: `Нужен ${m.name}`,
    message: `«${game}» не запустится без ${m.name}: Windows не найдёт ${dlls}. ` +
      `Скачайте и установите ${m.name} с официального сайта, затем нажмите «Играть» ещё раз.`,
    confirmText: 'Открыть страницу загрузки',
    cancelText: 'Запустить всё равно',
  });
  if (open) {
    await electron()?.openExternal?.(m.url);
    return false;
  }
  return launchGameWithChecks(id, dlg, { skipRedistCheck: true });
}
