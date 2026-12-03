import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import { matchGameTitle } from './utils/matchGameTitle';
import api from './api';
import { API_URL } from './api/config';
import { LIBRARY_CHANGED_EVENT } from './utils/libraryEvents';
import { openChatWindow } from './utils/openChat';
import SidebarGames from './pages/library/Slidebar';
import BottomBar from './pages/bottomBar/BottomBar';
import { Navbar } from './pages/navigation/Navbar';
import { isElectron } from './App';
import { connectChat, disconnectChat, sendWS } from './api/chat';
import { initPresence } from './api/presence';
import { initCallManager, startCall } from './api/call';
import { initGroupCallManager, joinGroupCall, startGroupCall } from './api/groupCall';
import CallOverlay from './components/CallOverlay';
import GroupCallOverlay from './components/GroupCallOverlay';
import VoiceConnectedBar from './components/voice/VoiceConnectedBar';
import VoiceInviteToast from './components/voice/VoiceInviteToast';
import { Slot } from './utils/extSlots';
import { useAdultConsent } from './components/AdultGate/AdultGate';
import { fetchItchFiles } from './pages/market/itchFiles';
import { initVoiceChannels } from './api/voiceChannel';
import { setProStatus } from './api/mediaQuality';
import { useAuth } from './context/AuthContext';
import { useConnectivity } from './context/ConnectivityContext';
import { applyLauncherTheme, useLauncherThemeSync } from './components/profileThemes';
import LauncherBackdrop from './components/LauncherBackdrop';
import ScrollTopButton from './components/ScrollTopButton';
import { useSearchHotkey } from './utils/searchHotkey';
import ThemeDecor from './components/ThemeDecor';
import { applyLauncherBackground } from './components/launcherBackground';
import { reportDownload } from './api/downloadStats';
import { localClock } from './utils/localClock';
import { reportScan, type ScanResult } from './api/scanReports';
import { initRemoteInstall } from './api/remoteInstall';
import { initFriendActivity } from './api/friendActivity';
import { useWeakGpuPrompt } from './utils/weakGpu';
import { afterGameExit, formatBytes, type AfterExitResult } from './api/cloudSaves';
import { useProUpgradeDialog } from './components/ProUpgradeDialog';
import { checkInstalledUpdates } from './utils/torrentUpdate';
import { showWishlistNotices } from './api/wishlist';
import { onChatEvent } from './api/chat';
import { nativeNotify } from './utils/nativeNotify';
import { listenAchievementUnlocks } from './api/achievements';
import FirstRunStorageModal from './components/FirstRunStorageModal';
import { InstallFlowProvider } from './context/InstallFlowContext';
import { useDialog } from './components/Dialogs';
import { usePendingRedeem } from './utils/pendingRedeem';
import { usePageRefreshKey } from './utils/pageRefresh';
import { showQuickExit, type QuickExitInfo } from './utils/launchResult';
import { type InstallExtrasInfo } from './utils/installExtras';
import InstallExtrasDialog from './components/InstallExtrasDialog';

// Накопленное время в игре до отправки на сервер: по аккаунту и записи реестра лаунчера
type PlayBucket = { userId: number; regId: string; name: string; catalogId: number; pending: number; inFlight: boolean; done: boolean };
// сервер принимает одну отправку не длиннее 6 часов
const PLAY_REPORT_MAX_MS = 6 * 60 * 60 * 1000;

// Суточный предел зачёта времени исчерпан — говорим один раз за сутки, а не молча теряем время
function notifyPlaytimeCap() {
  const day = new Date().toDateString();
  try {
    if (localStorage.getItem('lh-playtime-cap-day') === day) return;
    localStorage.setItem('lh-playtime-cap-day', day);
  } catch { /* хранилище недоступно — покажем ещё раз */ }
  nativeNotify({
    title: 'Время в игре на сегодня больше не засчитывается',
    body: 'За сутки на аккаунт засчитывается до 16 часов игры. Завтра счёт продолжится.',
    tag: 'lh-playtime-cap',
    kind: 'game',
  });
}

export default function MainLayout({ children }: { children?: ReactNode }) {
  const { user } = useAuth();
  const { offline, reconnectKey } = useConnectivity();
  const navigate = useNavigate();

  // Pro-статус нужен медиа-модулю (SD/HD) вне React-дерева.
  useEffect(() => {
    setProStatus(!!user?.profile?.is_pro);
  }, [user?.profile?.is_pro]);

  // Клик по системному уведомлению Windows: окно уже поднято main-процессом,
  // здесь — переход к нужному разделу
  useEffect(() => {
    const electron = (window as any).electron;
    const off = electron?.onNotifyClick?.((payload: { type?: string; userId?: number; username?: string; id?: number; channelId?: number } | null) => {
      try { window.focus(); } catch { /* ignore */ }
      if (payload?.type === 'friends') navigate('/friends');
      else if (payload?.type === 'profile' && payload.username) navigate(`/profile/${encodeURIComponent(payload.username)}`);
      else if (payload?.type === 'chat' && payload.userId) openChatWindow(payload.userId);
      else if (payload?.type === 'group') openChatWindow();
      else if (payload?.type === 'news' && payload.id) navigate(`/news?id=${payload.id}`);
      else if (payload?.type === 'community' && payload.id) navigate(`/community/${payload.id}`, { state: { tab: 'voice', channelId: payload.channelId } });
      else if (payload?.type === 'settings') navigate('/settings');
      else if (payload?.type === 'support' && payload.id) navigate(`/support?ticket=${payload.id}`);
      else if (payload?.type === 'support-manage') navigate(payload.id ? `/support/manage?ticket=${payload.id}` : '/support/manage');
      // payload.type === 'call' — оверлей звонка и так открыт в фокусе
    });
    return () => off?.();
  }, [navigate]);

  // Игра закрылась сразу после запуска из лаунчера — объясняем, что произошло
  const dialog = useDialog();
  // предложение Pro после игры (облачные сохранения): ref — обработчик выхода из игры подписан один раз
  const offerPro = useProUpgradeDialog();
  const offerProRef = useRef(offerPro);
  offerProRef.current = offerPro;
  // покупка с GGSEL, начатая до входа, — активировать сразу после входа
  const { updateProfile } = useAuth();
  usePendingRedeem(user?.id, dialog, updateProfile);
  const pageKey = usePageRefreshKey();
  useEffect(() => {
    const electron = (window as any).electron;
    const off = electron?.onGameQuickExit?.((info: QuickExitInfo) => { void showQuickExit(info, dialog); });
    return () => off?.();
  }, [dialog]);

  // После установки: в раздаче есть DLC и дополнения, которые лаунчер не ставит сам, и инструкции к ним
  const [installExtras, setInstallExtras] = useState<InstallExtrasInfo | null>(null);
  useEffect(() => {
    const electron = (window as any).electron;
    const off = electron?.onInstallExtras?.((info: InstallExtrasInfo) => { if (info?.items?.length) setInstallExtras(info); });
    return () => off?.();
  }, []);

  // Итог проверки Защитником Windows после скачивания — в каталог, для других игроков
  useEffect(() => {
    const electron = (window as any).electron;
    const off = electron?.onScanResult?.((r: ScanResult) => reportScan(r));
    return () => off?.();
  }, []);

  // Завершённая установка — в статистику скачиваний (каталожный id приходит из electron)
  useEffect(() => {
    const electron = (window as any).electron;
    const off = electron?.onInstallProgress?.((p: { phase?: string; catalogId?: number }) => {
      if (p?.phase === 'done' && p.catalogId) reportDownload(p.catalogId, 'installed');
    });
    return () => off?.();
  }, []);

  // ===== Учёт времени в игре на аккаунте =====
  // Время начисляет electron (process-watcher, событие playtime-tick): не больше минуты за проверку,
  // отдельно для каждой игры, с паузой на сон ПК. Окно копит его по играм и отправляет на сервер
  // раз в минуту, при выходе из игры и при закрытии окна. Каталожный id приходит из electron
  // (catalogId); для старых записей без него сопоставляем имя игры со списком библиотеки.
  const mainRef = useRef<HTMLElement>(null);
  useSearchHotkey(); // Ctrl+F — поиск на текущей странице
  const playBucketsRef = useRef(new Map<string, PlayBucket>());
  const userIdRef = useRef<number>(0);
  userIdRef.current = Number(user?.id) || 0;
  const libraryRef = useRef<{ id: number; title: string }[]>([]);
  const flushPlayRef = useRef<(regId?: string) => void>(() => {});
  // Игра без catalogId, а библиотека ещё не загрузилась: досылаем, как только список подтянется
  const resolvePendingLaunchRef = useRef<() => void>(() => {});

  const refreshLibraryRef = () => {
    api.get('/library/')
      .then(res => {
        libraryRef.current = (res.data || []).map((e: any) => ({
          id: Number(e.game_id),
          title: String(e.game?.title || ''),
        }));
        resolvePendingLaunchRef.current?.();
        // Установленным играм — название из каталога: иначе оверлей и «Играет в …» показывали
        // имя раздачи («stardew_valley_78674»)
        const titles = new Map(libraryRef.current.map((g) => [g.id, g.title]));
        const electron = (window as any).electron;
        void electron?.installedGames?.().then((list: { id: string; catalogId?: number; title?: string }[]) => {
          for (const g of list || []) {
            const title = titles.get(Number(g.catalogId) || 0);
            if (title && g.title !== title) void electron?.setGameTitle?.(g.id, title);
          }
        }).catch(() => {});
      })
      .catch(() => { /* офлайн — обновим при следующем событии */ });
  };

  // номер части обязан совпасть (MW2 ≠ MW4), римские цифры = арабские — utils/matchGameTitle.ts
  const matchCatalogGame = (registryName?: string) => matchGameTitle(registryName, libraryRef.current);

  // Каталожный id: electron присылает его напрямую (id в реестре — id скачивания),
  // а для старых записей без catalogId сопоставляем игру по имени из библиотеки.
  const resolveCatalogId = (g: { name?: string; catalogId?: number } | null | undefined) => {
    const byId = Number(g?.catalogId) || 0;
    if (byId > 0) return byId;
    return matchCatalogGame(g?.name);
  };

  // Отправка накопленного: regId — только эта игра (вышла из игры), без него — всё, что набралось за минуту.
  // Пока запрос в пути, по этой игре ничего не шлём: иначе одно и то же время уходило дважды.
  flushPlayRef.current = (regId?: string) => {
    const buckets = playBucketsRef.current;
    for (const [key, b] of [...buckets]) {
      if (regId !== undefined && b.regId !== regId) continue;
      if (b.userId !== userIdRef.current) { buckets.delete(key); continue; } // аккаунт сменился
      if (b.inFlight || b.pending < (regId !== undefined ? 1000 : 60_000)) continue;
      const gameId = b.catalogId || matchCatalogGame(b.name);
      if (gameId <= 0) {
        if (libraryRef.current.length === 0) refreshLibraryRef();
        continue; // сопоставим, когда подтянется библиотека
      }
      b.catalogId = gameId;
      const ms = Math.min(b.pending, PLAY_REPORT_MAX_MS);
      b.inFlight = true;
      api.post('/library/playtime', { game_id: gameId, session_ms: ms, ...localClock() })
        .then((res) => {
          b.pending = Math.max(0, b.pending - ms);
          if (res?.data?.daily_cap_reached) notifyPlaytimeCap();
        })
        .catch((err) => {
          // сервер отверг (игры нет в каталоге и т. п.) — не повторяем бесконечно; офлайн — досошлём позже
          const st = Number(err?.response?.status) || 0;
          if (st === 400 || st === 404) b.pending = Math.max(0, b.pending - ms);
        })
        .finally(() => {
          b.inFlight = false;
          if (b.pending <= 0 && b.done) buckets.delete(key);
        });
    }
  };
  resolvePendingLaunchRef.current = () => flushPlayRef.current();

  useEffect(() => {
    refreshLibraryRef();
    const onLibraryChanged = () => refreshLibraryRef();
    window.addEventListener(LIBRARY_CHANGED_EVENT, onLibraryChanged);
    return () => window.removeEventListener(LIBRARY_CHANGED_EVENT, onLibraryChanged);
  }, []);

  // Тема лаунчера: перекрашивает весь интерфейс через CSS-переменные
  const launcherThemeId = (user?.profile as any)?.launcher_theme_id as string | undefined;
  useEffect(() => { applyLauncherTheme(launcherThemeId); }, [launcherThemeId]);
  useLauncherThemeSync();

  // Фон лаунчера: применяем сохранённый (в т.ч. если окно открылось позже)
  const launcherBg = (user?.profile as any)?.launcher_background_url;
  useEffect(() => {
    if (launcherBg) {
      applyLauncherBackground({
        url: launcherBg,
        isVideo: (user?.profile as any)?.launcher_background_is_video,
        scale: (user?.profile as any)?.launcher_background_scale,
        blur: (user?.profile as any)?.launcher_background_blur,
        opacity: (user?.profile as any)?.launcher_background_opacity,
        offsetX: (user?.profile as any)?.launcher_background_offset_x,
        offsetY: (user?.profile as any)?.launcher_background_offset_y,
      });
    } else {
      applyLauncherBackground(null);
    }
  }, [launcherBg]);

  // «Друг запустил игру» — всплывающее уведомление (в колокольчик не попадает)
  useEffect(() => (user?.id ? initFriendActivity(user.id) : undefined), [user?.id]);
  useWeakGpuPrompt(isElectron);

  // Удалённая установка с телефона: команда открывает страницу игры, та запускает загрузку.
  // Подписка раньше подключения WS — чтобы device.hello ушёл уже на первом __open.
  useEffect(() => initRemoteInstall((cmd) => {
    navigate(`/library/games/${cmd.game_id}`, { state: { remoteInstall: cmd } });
  }), [navigate]);

  // WS-подключение из главного окна: пользователь «в сети», пока запущен лаунчер
  useEffect(() => {
    if (offline) return;
    connectChat();
    return () => disconnectChat();
  }, [offline, reconnectKey]);

  // Учёт времени в игре живёт отдельно от онлайна: офлайн-режим и
  // переподключения WS не должны выключать отчёт сессий.
  useEffect(() => {
    const electron = (window as any).electron;

    const unTick = electron?.onPlaytimeTick?.((t: { id: string | number; catalogId?: number; name?: string; deltaMs: number }) => {
      const userId = userIdRef.current;
      const delta = Number(t?.deltaMs) || 0;
      if (!userId || delta <= 0) return; // не вошли — засчитывать некому
      const regId = String(t.id);
      const key = `${userId}|${regId}`;
      let b = playBucketsRef.current.get(key);
      if (!b) {
        b = { userId, regId, name: String(t.name || ''), catalogId: 0, pending: 0, inFlight: false, done: false };
        playBucketsRef.current.set(key, b);
      }
      b.done = false;
      b.catalogId = Number(t.catalogId) || b.catalogId;
      b.pending += delta;
    });

    const unGame = electron?.onGameState?.((g: { running: boolean; name?: string; id?: string | number; catalogId?: number }) => {
      // id игры из каталога — сервер по нему отдаст друзьям обложку (мини-превью)
      sendWS({ type: 'presence.game', game: g?.running ? (g.name || '') : '', game_id: g?.running ? resolveCatalogId(g) : 0 });

      if (!g?.running) {
        // облачные сохранения: игра закрылась — загрузить изменившиеся сохранения
        const closedId = resolveCatalogId(g);
        if (closedId > 0) {
          void electron?.installedGames?.().then((list: { id: string | number; installPath?: string }[]) => {
            const entry = (list || []).find((x) => String(x.id) === String(g.id));
            return afterGameExit(closedId, entry?.installPath || '');
          }).then((res: AfterExitResult | undefined) => {
            const n = res?.proNudge;
            if (!n) return;
            void offerProRef.current({
              title: 'Сохранения только на этом компьютере',
              message: `Сохранения «${n.title}» (${formatBytes(n.size)}) хранятся только здесь: переустановка Windows или поломка диска — и прогресс пропал. ` +
                'С Lustre Pro лаунчер сам загружает их в облако после каждой игры (2 ГБ, 20 версий на игру) — продолжайте на любом компьютере.',
            });
          }).catch(() => {});
        }
        // игра закрылась — отправляем её остаток сразу
        if (g?.id != null) {
          const regId = String(g.id);
          for (const b of playBucketsRef.current.values()) if (b.regId === regId) b.done = true;
          flushPlayRef.current(regId);
        }
      }
    });

    // Окно перезагрузили во время игры (смена аккаунта, «Перезагрузить»): возвращаем статус «Играет в …»
    void electron?.runningGames?.().then((list: { id: string; catalogId?: number; name?: string }[]) => {
      const g = list?.[0];
      if (g) sendWS({ type: 'presence.game', game: g.name || '', game_id: resolveCatalogId(g) }, { queue: true });
    }).catch(() => {});

    // Раз в минуту отправляем набравшееся, чтобы не потерять хвост при закрытии лаунчера или падении игры
    const playTimer = setInterval(() => {
      flushPlayRef.current();
      for (const [key, b] of [...playBucketsRef.current]) if (b.done && b.pending <= 0 && !b.inFlight) playBucketsRef.current.delete(key);
    }, 60_000);

    // Остаток — keepalive-запросом, который переживает закрытие окна. token — того аккаунта, за которым время копилось.
    const sendWithToken = (token: string | null, onlyUser: number) => {
      for (const b of playBucketsRef.current.values()) {
        if (b.userId !== onlyUser || b.inFlight || b.pending < 1000) continue;
        const gameId = b.catalogId || matchCatalogGame(b.name);
        if (gameId <= 0) continue;
        const ms = Math.min(b.pending, PLAY_REPORT_MAX_MS);
        try {
          fetch(`${API_URL}/library/playtime`, {
            method: 'POST',
            keepalive: true,
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify({ game_id: gameId, session_ms: ms, ...localClock() }),
          }).catch(() => {});
          b.pending = Math.max(0, b.pending - ms);
        } catch { /* ignore */ }
      }
    };
    const flushOnClose = () => sendWithToken(localStorage.getItem('token'), userIdRef.current);
    window.addEventListener('beforeunload', flushOnClose);
    // Смена аккаунта в окне выбора аккаунта: оно записывает новый токен, затем это окно перезагружается.
    // Остаток досылаем старым токеном — иначе он ушёл бы на новый аккаунт.
    const onTokenChange = (e: StorageEvent) => {
      if (e.key !== 'token' || !e.oldValue || e.oldValue === e.newValue) return;
      sendWithToken(e.oldValue, userIdRef.current);
      const uid = userIdRef.current;
      for (const [key, b] of [...playBucketsRef.current]) if (b.userId === uid && !b.inFlight) playBucketsRef.current.delete(key);
    };
    window.addEventListener('storage', onTokenChange);

    return () => {
      clearInterval(playTimer);
      unTick?.();
      unGame?.();
      window.removeEventListener('beforeunload', flushOnClose);
      window.removeEventListener('storage', onTokenChange);
    };
  }, []);

  // Достижения, открытые во время игры: лаунчер следит за файлом эмулятора, здесь — на сервер и уведомление
  useEffect(() => (user?.id ? listenAchievementUnlocks() : undefined), [user?.id]);

  // «Играть вместе»: друг отметил «Готов играть» в игре из вашей библиотеки
  useEffect(() => {
    if (!user?.id) return undefined;
    return onChatEvent((data: any) => {
      if (data?.type !== 'lobby.ready' || Number(data.user_id) === user.id) return;
      nativeNotify({
        title: `${data.name || 'Друг'} готов играть`,
        body: `«${data.title}» — откройте игру и позовите его`,
        tag: `lh-ready-${data.user_id}-${data.game_id}`,
        kind: 'game',
      });
    });
  }, [user?.id]);

  // Обновления установленных игр: раздачу заменили в каталоге — уведомление (через минуту после
  // запуска, потом раз в 6 часов). Само обновление — кнопкой на странице игры в библиотеке.
  useEffect(() => {
    const electron = (window as any).electron;
    if (!user?.id || !electron?.installedGames) return;
    const run = () => {
      void checkInstalledUpdates(electron).catch(() => {});
      void showWishlistNotices().catch(() => {}); // игра из вишлиста появилась / обновилась
    };
    const first = window.setTimeout(run, 60_000);
    const timer = window.setInterval(run, 6 * 3600_000);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  // Голосовые каналы сообществ (как в Discord): присутствие и подключение живут в главном окне
  useEffect(() => { if (user?.id) initVoiceChannels(user.id); }, [user?.id]);

  // Первый вход: игры 18+ скрыты, один раз предлагаем их показывать
  const { offer: offerAdult } = useAdultConsent();
  useEffect(() => { if (user?.id) offerAdult(); }, [user?.id, offerAdult]);

  // Ссылка itch.io протухла за время обрыва загрузки — получаем новую на бэкенде
  useEffect(() => {
    const electron = (window as any).electron;
    return electron?.onHttpLinkExpired?.(async ({ id, page, filename }: { id: string; page: string; filename?: string }) => {
      try {
        const files = await fetchItchFiles(page);
        const file = files.find((f) => filename && f.filename === filename) ?? (files.length === 1 ? files[0] : undefined);
        electron.httpRelink(id, file?.url || '');
      } catch {
        electron.httpRelink(id, '');
      }
    });
  }, []);

  // Менеджер звонков + presence живут в главном окне
  useEffect(() => {
    if (offline) return;
    const stopCalls = initCallManager();
    const stopGroupCalls = initGroupCallManager();
    const stopPresence = initPresence();
    const electron = (window as any).electron;
    // Звонок из другого окна (окно чата делегирует главному окну)
    const unStartCall = electron?.onStartCall?.((peer: { id: number; username: string; display_name?: string; avatar_url?: string; video?: boolean }) => {
      if (peer?.id) startCall(peer, !!peer.video);
    });
    // Групповой звонок из другого окна (окно групп делегирует главному окну)
    const runGroupCall = (payload: { groupId: number; groupName: string; callId?: string; me?: { id: number; username: string; display_name?: string; avatar_url?: string } }) => {
      if (!payload?.groupId) return;
      const me = payload.me || { id: user?.id || 0, username: user?.username || 'Вы', display_name: (user?.profile as any)?.display_name || user?.username, avatar_url: (user?.profile as any)?.avatar_url };
      if (payload.callId) joinGroupCall(payload.callId, payload.groupId, payload.groupName, me);
      else startGroupCall(payload.groupId, payload.groupName, me);
    };
    const unStartGroupCall = electron?.onStartGroupCall?.(runGroupCall);
    // Веб-режим: окно чата (popup) просит главное окно начать звонок через localStorage
    const onStartCallStorage = (e: StorageEvent) => {
      if (!e.newValue) return;
      try {
        if (e.key === 'lh_start_call') {
          const peer = JSON.parse(e.newValue);
          if (peer?.id) startCall(peer, !!peer.video);
        } else if (e.key === 'lh_start_group_call') {
          runGroupCall(JSON.parse(e.newValue));
        }
      } catch { /* ignore */ }
    };
    window.addEventListener('storage', onStartCallStorage);
    return () => {
      stopCalls();
      stopGroupCalls();
      stopPresence();
      unStartCall?.();
      unStartGroupCall?.();
      window.removeEventListener('storage', onStartCallStorage);
    };
  }, [offline, reconnectKey]);

  return (
    <InstallFlowProvider>
    <div className="flex flex-col h-screen w-full bg-main-bg overflow-hidden font-sans text-pearl">
      <Navbar />

      <div className="flex flex-1 overflow-hidden relative">
        <SidebarGames />
        <VoiceConnectedBar />
        <VoiceInviteToast />
        <Slot name="layout" />
        {/* первый запуск: где хранить игры (один раз, см. FirstRunStorageModal) */}
        {isElectron && user?.id ? <FirstRunStorageModal /> : null}
        {installExtras ? <InstallExtrasDialog info={installExtras} onClose={() => setInstallExtras(null)} /> : null}

        <main ref={mainRef} className="flex-1 overflow-y-auto custom-scrollbar relative">

          {/* Фон: неоновая сетка/сканлайны/glow-пятна в стиле шаблонов */}
          <ThemeDecor />

          {/* Фон: пользовательский (изображение/видео) или стандартная сетка */}
          <LauncherBackdrop />

          {/* КОНТЕНТ СТРАНИЦЫ */}
          {/* key: кнопка ⟳ в навигации пересоздаёт только страницу (utils/pageRefresh.ts) */}
          <div key={pageKey} data-page-content className="h-full w-full relative" style={{ zIndex: 10 }}>
            {children ?? <Outlet />}
          </div>

        </main>
        {/* Кнопка «наверх» поверх области страницы (вне <main>, чтобы не прокручивалась вместе с ней) */}
        <ScrollTopButton target={mainRef} />
      </div>
      {isElectron && <BottomBar />}
      <CallOverlay />
      <GroupCallOverlay />
    </div>
    </InstallFlowProvider>
  );
}
