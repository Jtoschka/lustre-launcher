// Код покупки, который нужно активировать после входа. Покупатель с GGSEL попадает на
// /redeem?uniquecode=… — если он ещё не вошёл, код запоминается и активируется сразу после
// входа или регистрации (см. usePendingRedeem в MainLayout).
import { useEffect, useRef } from 'react';
import { redeemProPromo } from '../api/subscriptions';

const KEY = 'lustre_pending_redeem';
const TTL_MS = 24 * 60 * 60 * 1000;

export function savePendingRedeem(code: string) {
  try { localStorage.setItem(KEY, JSON.stringify({ code, at: Date.now() })); } catch { /* приватный режим */ }
}

export function takePendingRedeem(): string | null {
  try {
    const raw = localStorage.getItem(KEY);
    localStorage.removeItem(KEY);
    if (!raw) return null;
    const { code, at } = JSON.parse(raw) as { code?: string; at?: number };
    return code && at && Date.now() - at < TTL_MS ? code : null;
  } catch {
    return null;
  }
}

type Dialogs = { alert: (o: { title: string; message: string; tone?: 'success' | 'info' }) => Promise<void> };

/** После входа: активировать отложенный код покупки и показать результат */
export function usePendingRedeem(userId: number | undefined, dialog: Dialogs, onProfile: (p: any) => void) {
  const done = useRef(false);
  useEffect(() => {
    if (!userId || done.current) return;
    const code = takePendingRedeem();
    if (!code) return;
    done.current = true;
    redeemProPromo(code).then(
      (res) => {
        if (res.profile) onProfile(res.profile);
        void dialog.alert({ title: 'Покупка активирована', message: res.message || 'Готово', tone: 'success' });
      },
      (e: any) => {
        void dialog.alert({ title: 'Покупку не удалось активировать', message: e?.response?.data?.error || 'Проверьте код покупки', tone: 'info' });
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);
}
