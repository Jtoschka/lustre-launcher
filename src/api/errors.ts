// Понятный текст ошибки запроса к серверу. Раньше страницы входа показывали общее
// «Не удалось зарегистрироваться», когда запрос вообще не дошёл до сервера (нет интернета,
// блокировка провайдером, VPN, антивирус), — игрок думал, что дело в логине или пароле.

/** Тайм-аут запросов входа и регистрации: без него «зависшее» соединение крутило кнопку бесконечно */
export const AUTH_TIMEOUT_MS = 30_000;

export const NO_CONNECTION_TEXT =
  'Нет связи с сервером Lustre. Проверьте интернет, отключите или включите VPN и прокси и убедитесь, ' +
  'что антивирус или брандмауэр не блокирует лаунчер.';

/** Запрос не получил ответа: нет сети, сервер недоступен, соединение оборвалось или истекло время */
export function isNoConnection(err: any): boolean {
  return !!err && !err.response && (err.isAxiosError || err.request || /network|timeout|aborted/i.test(String(err.code || err.message || '')));
}

/**
 * Текст ошибки для игрока: причина от сервера, если она есть; иначе — что случилось со связью
 * или с сервером; fallback — для остальных случаев.
 */
export function apiErrorMessage(err: any, fallback: string): string {
  const serverText = err?.response?.data?.error;
  if (typeof serverText === 'string' && serverText.trim()) return serverText;

  if (!err?.response) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return 'Нет подключения к интернету. Проверьте сеть и попробуйте ещё раз.';
    }
    if (/ECONNABORTED|ETIMEDOUT/i.test(String(err?.code || '')) || /timeout/i.test(String(err?.message || ''))) {
      return 'Сервер Lustre не ответил вовремя. Проверьте интернет или VPN и попробуйте ещё раз.';
    }
    if (isNoConnection(err)) return NO_CONNECTION_TEXT;
    return fallback;
  }

  const status = err.response.status;
  if (status === 429) return 'Слишком много попыток — подождите немного и попробуйте снова.';
  if (status >= 500) return 'Сервер Lustre временно недоступен. Попробуйте через пару минут.';
  return fallback;
}
