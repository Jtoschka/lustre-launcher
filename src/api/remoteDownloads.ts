import { onChatEvent, sendWS } from './chat';
import { nativeNotify } from '../utils/nativeNotify';
import type { Download } from '../pages/market/types';

// Загрузки на ПК с телефона: лаунчер присылает серверу снимок своих загрузок (downloads.state),
// телефон видит прогресс и может поставить скачанную игру, приостановить или продолжить загрузку.
// Команда приходит сообщением remote.download.cmd, ответ — remote.download.ack.
// Удалять загрузки и обходить проверку Защитника с телефона нельзя (сервер такие команды не шлёт,
// а здесь они и не обрабатываются).

const ENABLED_KEY = 'lustre_remote_downloads';
const AUTO_ALL_KEY = 'lustre_auto_install_all';
const MIN_INTERVAL = 3000;

/** Управление загрузками с телефона (по умолчанию включено) */
export function isRemoteDownloadsEnabled(): boolean {
  try { return localStorage.getItem(ENABLED_KEY) !== '0'; } catch { return true; }
}
export function setRemoteDownloadsEnabled(on: boolean) {
  try { localStorage.setItem(ENABLED_KEY, on ? '1' : '0'); } catch { /* ignore */ }
  window.dispatchEvent(new Event('lustre-remote-downloads'));
}
/** Ставить любую загрузку сразу, как докачается (по умолчанию выключено) */
export function isAutoInstallAll(): boolean {
  try { return localStorage.getItem(AUTO_ALL_KEY) === '1'; } catch { return false; }
}
export function setAutoInstallAll(on: boolean) {
  try { localStorage.setItem(AUTO_ALL_KEY, on ? '1' : '0'); } catch { /* ignore */ }
}

/** Почему установке нужен человек за компьютером */
export type Attention = 'admin' | 'threat' | 'crack' | 'wizard' | 'folder';

type InstallProgress = { gameId: string; phase?: string; percent?: number; bytes?: number; queued?: boolean; awaitingAdmin?: boolean };
type Finished = { id: string; title: string; ok: boolean; error?: string; at: number };

export type RemoteDownloadsDeps = {
  /** поставить скачанную загрузку (как кнопка «Установить»), без окна выбора папки */
  install: (id: string, title: string) => void;
  /** загрузки, которые прямо сейчас ждут решения игрока в окне лаунчера */
  attention: () => Record<string, Attention>;
  /** игра поставится сама, когда докачается */
  isAuto: (d: Download) => boolean;
};

const finished: Finished[] = [];
let requestSend: (() => void) | null = null;

/** Итог установки, запущенной с телефона или автоматически, — уходит на телефон (и пушем) */
export function reportRemoteFinished(id: string, title: string, ok: boolean, error = '') {
  finished.unshift({ id, title: title.slice(0, 200), ok, error: error.slice(0, 300), at: Date.now() });
  finished.splice(10);
  requestSend?.();
}

/** Состояние окон лаунчера изменилось — отправить снимок заново */
export function remoteDownloadsChanged() {
  requestSend?.();
}

const PHASES = new Set(['scan', 'install', 'installer']);

// Готовность соединения общая для модуля: снимок сервер принимает только после device.hello
// (его шлёт remoteInstall.ts по __open). Мост может создаться заново посреди соединения
// (перемонтирование провайдера) — тогда он узнаёт отсюда, что hello уже ушёл.
let linkReady = false;
const readyListeners = new Set<() => void>();
onChatEvent((ev: any) => {
  if (ev?.type === '__close') { linkReady = false; return; }
  if (ev?.type !== '__open') return;
  linkReady = false;
  const electron = (window as any).electron;
  if (!electron?.getDeviceInfo) return;
  // ответ того же IPC, что и у device.hello, плюс запас: подписка remoteInstall.ts может сработать позже
  void electron.getDeviceInfo().catch(() => null).then(() => {
    setTimeout(() => { linkReady = true; readyListeners.forEach((f) => f()); }, 1500);
  });
});

export function startRemoteDownloads(deps: RemoteDownloadsDeps): () => void {
  const electron = (window as any).electron;
  if (!electron?.getDeviceInfo || !electron.onTorrentUpdate) return () => {};

  let downloads: Download[] = [];
  const installs = new Map<string, InstallProgress>();
  let titles: Record<string, string> = {};
  let lastSent = '';
  let lastAt = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const refreshTitles = () => electron.downloadTitles?.().then((t: any) => { titles = t || {}; }).catch(() => {});

  const snapshot = () => {
    if (!isRemoteDownloadsEnabled()) return { disabled: true, items: [], finished: [] };
    const attention = deps.attention();
    const items = downloads.map((d) => {
      const ins = installs.get(d.id);
      let install: Record<string, unknown> | undefined;
      if (ins && ins.phase && PHASES.has(ins.phase)) {
        install = { phase: ins.phase, percent: ins.percent ?? -1, bytes: ins.bytes || 0, queued: !!ins.queued };
        if (ins.phase === 'installer') install.attention = 'wizard';
        else if (ins.awaitingAdmin) install.attention = 'admin';
      }
      const att = attention[d.id];
      if (att) install = { ...(install || { phase: 'install', percent: -1 }), attention: att };
      const eta = Number(d.eta) || 0;
      return {
        id: d.id,
        title: titles[String(d.id).toLowerCase()] || d.gameTitle || '',
        game_id: Number(d.gameId) || 0,
        status: d.status,
        progress: Number(d.progress) || 0,
        size: Math.round(Number(d.totalSize) || 0),
        downloaded: Math.round(Number(d.downloaded) || 0),
        speed: Math.round(Number(d.downloadSpeed) || 0),
        // qBittorrent: 8640000 — «бесконечно»
        eta: eta > 0 && eta < 8640000 ? Math.round(eta) : 0,
        source: /^[0-9a-f]{40}$/i.test(d.id) ? 'torrent' : 'http',
        auto: deps.isAuto(d),
        ...(d.error ? { error: String(d.error) } : {}),
        ...(install ? { install } : {}),
      };
    });
    return { disabled: false, items, finished };
  };

  const send = (force = false) => {
    if (timer) { clearTimeout(timer); timer = null; }
    if (!linkReady) return;
    const wait = MIN_INTERVAL - (Date.now() - lastAt);
    if (wait > 0 && !force) { timer = setTimeout(() => send(), wait); return; }
    const snap = snapshot();
    const json = JSON.stringify(snap);
    if (json === lastSent && !force) return;
    if (sendWS({ type: 'downloads.state', downloads: snap })) { lastSent = json; lastAt = Date.now(); }
  };
  requestSend = () => send();

  const ack = (commandId: string, error = '') => {
    sendWS({ type: 'remote.download.ack', command_id: commandId, status: error ? 'error' : 'ok', error });
  };

  const handleCommand = async (ev: any) => {
    const commandId = String(ev.command_id || '');
    const id = String(ev.download_id || '');
    if (!commandId) return;
    if (!isRemoteDownloadsEnabled()) { ack(commandId, 'Управление с телефона выключено в настройках лаунчера'); return; }
    const d = downloads.find((x) => x.id === id);
    if (!d) { ack(commandId, 'Загрузка не найдена'); return; }
    const title = titles[id.toLowerCase()] || d.gameTitle || 'Игра';
    try {
      switch (ev.action) {
        case 'pause':
          await electron.torrentPause(id);
          break;
        case 'resume':
          await electron.torrentResume(id);
          break;
        case 'install': {
          if (d.status !== 'completed') { ack(commandId, 'Загрузка ещё не завершена'); return; }
          if (installs.has(id) || deps.attention()[id]) { ack(commandId, 'Игра уже устанавливается'); return; }
          nativeNotify({ title: 'Установка с телефона', body: `«${title}» — начинаем установку`, kind: 'game' });
          deps.install(id, title);
          break;
        }
        default:
          ack(commandId, 'Неизвестная команда');
          return;
      }
      ack(commandId);
    } catch (e: any) {
      ack(commandId, e?.message || 'Не удалось выполнить команду');
    }
    send();
  };

  const offWs = onChatEvent((ev: any) => {
    if (ev?.type === 'remote.download.cmd') void handleCommand(ev);
  });

  const offTorrents = electron.onTorrentUpdate((list: Download[] | null) => {
    if (!Array.isArray(list)) return;
    // новая загрузка — освежаем названия из каталога
    const known = new Set(downloads.map((d) => d.id));
    if (list.some((d) => !known.has(d.id))) void refreshTitles();
    downloads = list;
    send();
  });
  const offInstall = electron.onInstallProgress?.((p: InstallProgress) => {
    if (!p?.gameId) return;
    if (p.phase === 'idle' || p.phase === 'done') installs.delete(p.gameId);
    else installs.set(p.gameId, { ...(installs.get(p.gameId) || {}), ...p });
    send();
  });
  electron.getInstallStatus?.().then((list: InstallProgress[]) => {
    for (const p of list || []) if (p?.gameId) installs.set(p.gameId, p);
  }).catch(() => {});
  electron.torrentList?.().then((list: Download[]) => { if (Array.isArray(list)) downloads = list; send(); }).catch(() => {});
  void refreshTitles();

  // настройку выключили или включили — сообщаем сразу
  const onSetting = () => send(true);
  window.addEventListener('lustre-remote-downloads', onSetting);
  // новое подключение (hello ушёл): полный снимок заново
  const onReady = () => { lastSent = ''; send(true); };
  readyListeners.add(onReady);
  if (linkReady) send(true);

  return () => {
    requestSend = null;
    if (timer) clearTimeout(timer);
    offWs();
    if (typeof offTorrents === 'function') offTorrents();
    if (typeof offInstall === 'function') offInstall();
    window.removeEventListener('lustre-remote-downloads', onSetting);
    readyListeners.delete(onReady);
  };
}
