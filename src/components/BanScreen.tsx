import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { ShieldBan } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { onChatEvent } from '../api/chat';
import { banFromPayload, banUntilText, clearBan, getBan, reportBan, subscribeBan, type BanInfo } from '../utils/banState';
import { SUPPORT_EMAIL } from './OfficialLinks';

const fmt = (iso: string) => new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/**
 * Экран бана поверх приложения: сервер ответил 403 account_banned / ip_banned или прислал
 * по WebSocket account.banned (бан выдан, пока лаунчер открыт). Показывает причину и срок.
 * Бан отзывает все сессии, поэтому после разбана или истечения срока нужно войти заново.
 */
export function BanScreen() {
  const { pathname } = useLocation();
  const { user, logout } = useAuth();
  const [ban, setBan] = useState<BanInfo | null>(getBan());
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => subscribeBan((b) => { setBan(b); setNow(Date.now()); }), []);
  // Бан во время работы: событие приходит перед разрывом соединения
  useEffect(() => onChatEvent((data) => {
    if (data?.type === 'account.banned') {
      const b = banFromPayload(data);
      if (b) reportBan(b);
    }
  }), []);

  // Временный бан: отсчёт до окончания
  const expiresAt = ban?.expires_at ? new Date(ban.expires_at).getTime() : 0;
  useEffect(() => {
    if (!expiresAt) return;
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, [expiresAt]);

  // Игровой оверлей — прозрачное окно поверх игры: экран бана там не рисуем
  if (!ban || pathname.startsWith('/overlay')) return null;

  const expired = !!expiresAt && expiresAt <= now;
  const isIP = ban.kind === 'ip';
  const title = isIP ? 'Доступ с вашего IP-адреса заблокирован' : 'Ваш аккаунт заблокирован';

  const leave = () => {
    clearBan();
    if (user || !isIP) void logout();
  };

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/90 backdrop-blur-sm p-6" role="alertdialog" aria-modal="true" aria-labelledby="ban-title">
      <div className="tl-panel max-w-[520px] w-full p-7 flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <ShieldBan size={28} className="text-[var(--pink)] shrink-0" />
          <h2 id="ban-title" className="text-[20px] font-bold text-white">{expired ? 'Срок блокировки истёк' : title}</h2>
        </div>

        {expired ? (
          <p className="text-[15px] text-pearl/85">Блокировка закончилась. Войдите в аккаунт заново.</p>
        ) : (
          <>
            {ban.reason && (
              <div>
                <div className="text-[13px] uppercase tracking-wide text-[var(--muted)]">Причина</div>
                <p className="text-[15px] text-pearl/90 whitespace-pre-wrap tl-wrap mt-1">{ban.reason}</p>
              </div>
            )}
            <div className="flex flex-wrap gap-x-6 gap-y-2 text-[14px]">
              <div><span className="text-[var(--muted)]">Срок: </span><span className="text-white">{banUntilText(ban)}</span></div>
              {ban.created_at && <div><span className="text-[var(--muted)]">Выдан: </span><span className="text-white">{fmt(ban.created_at)}</span></div>}
            </div>
            <p className="text-[13px] text-[var(--muted)]">
              Если вы считаете блокировку ошибочной, напишите в поддержку: {SUPPORT_EMAIL}
            </p>
          </>
        )}

        <div className="flex justify-end gap-2 mt-1">
          {isIP && !user && !expired ? (
            <button className="tl-btn" onClick={() => clearBan()}>Закрыть</button>
          ) : (
            <button className="tl-btn" onClick={leave}>{expired ? 'Войти' : 'Выйти из аккаунта'}</button>
          )}
        </div>
      </div>
    </div>
  );
}
