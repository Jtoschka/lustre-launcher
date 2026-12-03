// Бот Telegram (@LustreHUB_bot): привязка аккаунта и уведомления. Бэкенд — controllers/telegram_bot.go.
import api from './index';

export type TelegramBotPrefKey = 'game_update' | 'wishlist' | 'friends' | 'support' | 'pro_expiry' | 'news';
export type TelegramBotPrefs = Record<TelegramBotPrefKey, boolean>;

export type TelegramBotStatus = {
  configured: boolean;
  bot_username: string;
  linked: boolean;
  blocked?: boolean;
  tg_username?: string;
  linked_at?: string;
  prefs?: TelegramBotPrefs;
};

export const getTelegramBot = () => api.get<TelegramBotStatus>('/telegram-bot/').then((r) => r.data);

/** Одноразовая ссылка t.me/<бот>?start=<код> (действует 10 минут) */
export const linkTelegramBot = () =>
  api.post<{ url: string; expires_at: string }>('/telegram-bot/link').then((r) => r.data);

export const unlinkTelegramBot = () => api.post('/telegram-bot/unlink');

export const updateTelegramBotPrefs = (prefs: Partial<TelegramBotPrefs>) =>
  api.put<{ prefs: TelegramBotPrefs }>('/telegram-bot/prefs', prefs).then((r) => r.data);
