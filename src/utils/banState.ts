/**
 * Глобальный бан (аккаунта или IP): сервер отвечает 403 с code account_banned / ip_banned
 * и данными бана, а по WebSocket присылает событие account.banned. Здесь — общее
 * состояние для экрана бана (BanScreen): кто угодно сообщает о бане, экран подписан.
 */

export type BanKind = 'account' | 'ip';

export interface BanInfo {
  id: number;
  kind: BanKind;
  reason: string;
  created_at: string;
  /** null — навсегда */
  expires_at: string | null;
  permanent: boolean;
}

export const BAN_CODES = ['account_banned', 'ip_banned'] as const;

let current: BanInfo | null = null;
const listeners = new Set<(ban: BanInfo | null) => void>();

/** Ответ сервера (тело ошибки или событие WS) с баном → BanInfo, иначе null */
export function banFromPayload(data: any): BanInfo | null {
  if (!data || !BAN_CODES.includes(data.code) || !data.ban) return null;
  const b = data.ban;
  return {
    id: Number(b.id) || 0,
    kind: b.kind === 'ip' || data.code === 'ip_banned' ? 'ip' : 'account',
    reason: String(b.reason || ''),
    created_at: String(b.created_at || ''),
    expires_at: b.expires_at ? String(b.expires_at) : null,
    permanent: !!b.permanent || !b.expires_at,
  };
}

/** Сообщить о бане (повтор того же бана экран не дёргает) */
export function reportBan(ban: BanInfo): void {
  if (current && current.id === ban.id && current.expires_at === ban.expires_at) return;
  current = ban;
  listeners.forEach((l) => l(current));
}

export function clearBan(): void {
  if (!current) return;
  current = null;
  listeners.forEach((l) => l(null));
}

export function getBan(): BanInfo | null {
  return current;
}

export function subscribeBan(listener: (ban: BanInfo | null) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Срок бана словами: «навсегда» или «до 05.12.2026, 14:00» */
export function banUntilText(ban: Pick<BanInfo, 'permanent' | 'expires_at'>): string {
  if (ban.permanent || !ban.expires_at) return 'навсегда';
  const d = new Date(ban.expires_at);
  return `до ${d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}`;
}
