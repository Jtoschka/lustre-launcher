import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getTelegramBot,
  linkTelegramBot,
  unlinkTelegramBot,
  updateTelegramBotPrefs,
  type TelegramBotPrefKey,
  type TelegramBotStatus,
} from '../../../api/telegramBot';
import { apiErrorMessage } from '../../../api/errors';
import SettingsToggle from './SettingsToggle';

const PREFS: { id: TelegramBotPrefKey; label: string }[] = [
  { id: 'game_update', label: 'Вышло обновление установленной игры' },
  { id: 'wishlist', label: 'Игра из вишлиста появилась в каталоге' },
  { id: 'friends', label: 'Заявки в друзья' },
  { id: 'support', label: 'Ответы поддержки' },
  { id: 'pro_expiry', label: 'Lustre Pro заканчивается через 3 дня' },
  { id: 'news', label: 'Важные новости' },
];

const POLL_MS = 3000;
const POLL_FOR_MS = 10 * 60_000; // столько живёт ссылка

function openExternal(url: string) {
  const electron = (window as any).electron;
  if (electron?.openExternal) { void electron.openExternal(url); return; }
  window.open(url, '_blank', 'noopener,noreferrer');
}

/** Блок «Telegram-бот» в настройках уведомлений: подключение, отключение и что присылать */
export default function TelegramBotSection() {
  const [st, setSt] = useState<TelegramBotStatus | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const pollRef = useRef<number | null>(null);

  const stopPoll = () => {
    if (pollRef.current) window.clearInterval(pollRef.current);
    pollRef.current = null;
    setWaiting(false);
  };

  const load = useCallback(() => getTelegramBot().then(setSt).catch((e) => setErr(apiErrorMessage(e, 'Не удалось загрузить настройки бота'))), []);
  useEffect(() => { void load(); return stopPoll; }, [load]);

  const connect = async () => {
    setBusy(true); setErr(null);
    try {
      const { url } = await linkTelegramBot();
      openExternal(url);
      // ждём, пока в Telegram нажмут «Запустить»
      stopPoll();
      setWaiting(true);
      const until = Date.now() + POLL_FOR_MS;
      pollRef.current = window.setInterval(async () => {
        if (Date.now() > until) { stopPoll(); return; }
        try {
          const s = await getTelegramBot();
          if (s.linked) { setSt(s); stopPoll(); }
        } catch { /* следующая попытка */ }
      }, POLL_MS);
    } catch (e) {
      setErr(apiErrorMessage(e, 'Не удалось получить ссылку на бота'));
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    setBusy(true); setErr(null);
    try {
      await unlinkTelegramBot();
      await load();
    } catch (e) {
      setErr(apiErrorMessage(e, 'Не удалось отключить бота'));
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (id: TelegramBotPrefKey) => {
    if (!st?.prefs) return;
    const next = !st.prefs[id];
    setSt({ ...st, prefs: { ...st.prefs, [id]: next } });
    try {
      const r = await updateTelegramBotPrefs({ [id]: next });
      setSt((s) => (s ? { ...s, prefs: r.prefs } : s));
    } catch (e) {
      setSt((s) => (s && s.prefs ? { ...s, prefs: { ...s.prefs, [id]: !next } } : s));
      setErr(apiErrorMessage(e, 'Не удалось сохранить настройку'));
    }
  };

  const bot = st?.bot_username || 'LustreHUB_bot';

  return (
    <section className="tl-panel p-[22px]">
      <h3 className="tl-head text-[11px] font-bold text-white mb-4" style={{ textShadow: 'var(--glow-sm)' }}>TELEGRAM-БОТ</h3>

      {!st ? (
        <p className="tl-term text-[15px] text-[var(--muted-2)]">{err || 'Загрузка…'}</p>
      ) : !st.configured ? (
        <p className="tl-term text-[15px] text-[var(--muted-2)]">Бот временно недоступен.</p>
      ) : !st.linked ? (
        <>
          <p className="tl-term text-[15px] text-[var(--muted-2)] mb-4">
            Уведомления об обновлениях игр, ответах поддержки и заявках в друзья — в Telegram, а ещё профиль,
            поиск по каталогу и обращения в поддержку прямо из чата с @{bot}.
          </p>
          <div className="flex items-center gap-3 flex-wrap">
            <button type="button" className="tl-btn solid" disabled={busy} onClick={() => void connect()}>Подключить бота</button>
            {waiting && <span className="tl-term text-[15px] tl-muted">Откройте Telegram и нажмите «Запустить» — жду подтверждения…</span>}
          </div>
        </>
      ) : (
        <>
          <div className="flex items-center gap-3 flex-wrap mb-4">
            <span className="tl-term text-[16px] tl-muted">
              Подключён{st.tg_username ? <> к <span className="tl-pink">@{st.tg_username}</span></> : null}
            </span>
            <button type="button" className="tl-btn ghost ml-auto" onClick={() => openExternal(`https://t.me/${bot}`)}>Открыть бота</button>
            <button type="button" className="tl-btn ghost" disabled={busy} onClick={() => void disconnect()}>Отключить</button>
          </div>
          {st.blocked && (
            <p className="tl-term text-[15px] text-amber-300/80 mb-3">
              Бот заблокирован в Telegram — разблокируйте его и напишите /start, чтобы уведомления снова приходили.
            </p>
          )}
          <div className="space-y-4">
            {PREFS.map((p) => (
              <SettingsToggle key={p.id} label={p.label} checked={!!st.prefs?.[p.id]} onChange={() => void toggle(p.id)} />
            ))}
          </div>
        </>
      )}
      {st && err && <p className="tl-term text-[15px] text-amber-300/80 mt-3">{err}</p>}
    </section>
  );
}
