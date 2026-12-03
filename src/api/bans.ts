import api from './index';
import type { ModerationAuthor } from './moderation';

/** Глобальный бан: аккаунт или IP-адрес/диапазон (moderator, manager, admin) */
export interface UserBan {
  id: number;
  kind: 'account' | 'ip';
  user_id: number | null;
  cidr: string;
  reason: string;
  banned_by_id: number;
  created_at: string;
  expires_at: string | null;
  revoked_at: string | null;
  revoked_by_id: number | null;
  revoke_reason: string;
  active: boolean;
  user?: ModerationAuthor;
  banned_by?: ModerationAuthor;
  revoked_by?: ModerationAuthor;
}

export type BanStatus = 'active' | 'all' | 'revoked' | 'expired';

export interface BanUserRow {
  id: number;
  username: string;
  role: string;
  display_name: string;
  avatar_url: string;
  created_at: string;
  last_seen_at: string | null;
  has_last_ip: boolean;
  ban_id: number | null;
  ban_expires_at: string | null;
}

export async function getBans(params: { status?: BanStatus; kind?: 'account' | 'ip' | ''; q?: string; offset?: number; limit?: number }): Promise<{ items: UserBan[]; total: number }> {
  const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined));
  const res = await api.get('/moderation/bans', { params: clean });
  return { items: res.data?.items || [], total: res.data?.total || 0 };
}

export async function searchBanUsers(q: string): Promise<BanUserRow[]> {
  const res = await api.get('/moderation/users', { params: { q } });
  return res.data?.items || [];
}

export interface CreateBanInput {
  kind: 'account' | 'ip';
  user_id?: number;
  ip?: string;
  reason: string;
  /** 0 — навсегда */
  duration_hours: number;
  /** для аккаунта: забанить и его последний IP */
  also_ip?: boolean;
}

export async function createBan(input: CreateBanInput): Promise<UserBan> {
  const res = await api.post('/moderation/bans', input);
  return res.data?.ban;
}

export async function revokeBan(id: number, reason = ''): Promise<UserBan> {
  const res = await api.delete(`/moderation/bans/${id}`, { data: { reason } });
  return res.data?.ban;
}

/** Сроки бана для выбора в интерфейсе (часы; 0 — навсегда) */
export const BAN_DURATIONS: [number, string][] = [
  [1, '1 час'],
  [24, '1 день'],
  [72, '3 дня'],
  [168, '7 дней'],
  [720, '30 дней'],
  [2160, '90 дней'],
  [0, 'Навсегда'],
];
