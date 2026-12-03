import { useCallback, useEffect, useState } from 'react';
import { getSupportBell, type SupportBell } from '../../api/support';
import { onChatEvent } from '../../api/chat';
import { nativeNotify } from '../../utils/nativeNotify';
import { playNotifSound } from '../../utils/notifyPrefs';
import { BELL_REFRESH_EVENT } from '../../utils/bell';

const EMPTY: SupportBell = { replies: [], awaiting: 0, awaiting_latest: [] };
const POLL_MS = 60_000;

// HashRouter в Electron, BrowserRouter в вебе
const onSupportPage = () => location.hash.startsWith('#/support') || location.pathname.startsWith('/support');

/**
 * Поддержка в колокольчике: пользователю — новые ответы на его обращения,
 * персоналу — обращения, которые ждут ответа. Сервер шлёт по WS support.reply
 * (ответила поддержка) и support.ticket (новый тикет или ответ пользователя) —
 * колокольчик обновляется сразу, а при свёрнутом окне приходит системное уведомление.
 */
export function useSupportBell(userId?: number, isStaff = false) {
  const [bell, setBell] = useState<SupportBell>(EMPTY);

  const load = useCallback(() => {
    if (!userId) return;
    getSupportBell().then(setBell).catch(() => { /* оставляем прошлое */ });
  }, [userId]);

  useEffect(() => {
    if (!userId) { setBell(EMPTY); return; }
    load();
    const off = onChatEvent((data: any) => {
      if (data?.type === 'support.reply') {
        load();
        if (!document.hasFocus() || !onSupportPage()) {
          const shown = nativeNotify({
            title: 'Ответ поддержки',
            body: data.subject ? `Обращение «${data.subject}»` : 'Поддержка ответила на ваше обращение',
            tag: `lh-support-${data.ticket_id}`,
            payload: { type: 'support', id: data.ticket_id },
            kind: 'notify',
          });
          if (shown) playNotifSound();
        }
      } else if (data?.type === 'support.ticket' && isStaff) {
        load();
        if (!document.hasFocus()) {
          nativeNotify({
            title: data.new ? 'Новое обращение в поддержку' : 'Ответ в обращении',
            body: data.subject || '',
            tag: `lh-support-staff-${data.ticket_id}`,
            payload: { type: 'support-manage', id: data.ticket_id },
            kind: 'notify',
          });
        }
      }
    });
    const onRefresh = () => load();
    window.addEventListener(BELL_REFRESH_EVENT, onRefresh);
    window.addEventListener('focus', onRefresh);
    const poll = setInterval(load, POLL_MS);
    return () => {
      off();
      window.removeEventListener(BELL_REFRESH_EVENT, onRefresh);
      window.removeEventListener('focus', onRefresh);
      clearInterval(poll);
    };
  }, [userId, isStaff, load]);

  return {
    replies: bell.replies,
    awaiting: isStaff ? bell.awaiting || 0 : 0,
    awaitingLatest: isStaff ? bell.awaiting_latest || [] : [],
    /** открыли тикет — ответ прочитан, убираем из колокольчика сразу */
    dropReply: (ticketId: number) => setBell((b) => ({ ...b, replies: b.replies.filter((r) => r.ticket_id !== ticketId) })),
  };
}
