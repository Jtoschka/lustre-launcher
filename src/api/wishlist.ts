// Вишлист (сервер: controllers/wishlist.go): игры каталога и игры, которых в каталоге ещё нет, —
// по ссылке на Steam или itch.io. Когда такую игру добавят в каталог или у игры выйдет новая
// раздача, приходит уведомление.
import api from './index';
import { nativeNotify } from '../utils/nativeNotify';

export type WishlistItem = {
  id: number;
  key: string;
  game_id: number | null;
  store_key: string;
  title: string;
  cover: string;
  url: string;
  in_catalog: boolean;
  notice_kind: '' | 'added' | 'updated';
  notice_at: string | null;
  notice_seen: boolean;
  created_at: string;
};

export const WISHLIST_CHANGED = 'lustre:wishlist-changed';
const changed = () => window.dispatchEvent(new Event(WISHLIST_CHANGED));

export async function getWishlist(): Promise<WishlistItem[]> {
  return (await api.get<{ items: WishlistItem[] }>('/wishlist')).data.items || [];
}

/** Добавить игру каталога или игру по ссылке на Steam / itch.io */
export async function addToWishlist(body: { game_id?: number; url?: string }): Promise<{ item: WishlistItem; already?: boolean }> {
  const { data } = await api.post('/wishlist', body);
  changed();
  return data;
}

export async function removeFromWishlist(id: number) {
  await api.delete(`/wishlist/${id}`);
  changed();
}

export async function removeGameFromWishlist(gameId: number) {
  await api.delete(`/wishlist/game/${gameId}`);
  changed();
}

/**
 * Непрочитанные уведомления вишлиста (игра появилась в каталоге / вышла новая версия) —
 * всплывающим уведомлением лаунчера, затем отмечаем показанными.
 */
export async function showWishlistNotices(): Promise<void> {
  const items = await getWishlist();
  const fresh = items.filter((i) => i.notice_kind && !i.notice_seen);
  if (!fresh.length) return;
  for (const i of fresh.slice(0, 5)) {
    nativeNotify({
      title: i.notice_kind === 'added' ? 'Игру из вишлиста можно скачать' : 'Новая версия игры из вишлиста',
      body: i.notice_kind === 'added' ? `«${i.title}» — раздача уже в Lustre` : `«${i.title}»: вышла новая версия`,
      tag: `lh-wish-${i.id}`,
      kind: 'game',
    });
  }
  if (fresh.length > 5) {
    nativeNotify({ title: 'Вишлист', body: `И ещё ${fresh.length - 5} игр из вишлиста — откройте вишлист`, tag: 'lh-wish-more', kind: 'game' });
  }
  await api.post('/wishlist/seen').catch(() => {});
}
