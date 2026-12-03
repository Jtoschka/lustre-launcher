// Покупка ключами на GGSEL — запасной способ рядом с оплатой через RollyPay (api/payments.ts).
// Кнопка открывает товар на GGSEL,
// после оплаты покупатель получает ключ и вводит его на странице Lustre Pro или на
// lustrehub.pro/redeem. Ссылки на товары приходят с сервера (GET /prices → buy_links).
import { useEffect, useState } from 'react';
import { getPublicPrices } from '../api/subscriptions';

type Dialogs = { alert: (o: { title: string; message: string; tone?: 'success' | 'info' }) => Promise<void> };
export type BuyLinks = Record<string, string>;

let cached: Promise<BuyLinks> | null = null;
let online: Promise<boolean> | null = null;

/** Включена ли оплата в лаунчере через RollyPay (GET /prices → online_payment) */
export function loadOnlinePayment(): Promise<boolean> {
  if (!online) {
    const p = getPublicPrices().then((r) => !!r.online_payment, () => false);
    online = p;
    void p.then((on) => { if (!on && online === p) online = null; }); // могли включить позже
  }
  return online;
}

export function useOnlinePayment(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let alive = true;
    void loadOnlinePayment().then((v) => { if (alive) setOn(v); });
    return () => { alive = false; };
  }, []);
  return on;
}

/**
 * Ссылки на товары GGSEL: id тарифа (month|quarter|year) или пакета монет → ссылка.
 * Пустой ответ не запоминается: ссылки могли прописать на сервере уже после открытия страницы.
 */
export function loadBuyLinks(fresh = false): Promise<BuyLinks> {
  if (!cached || fresh) {
    const p: Promise<BuyLinks> = getPublicPrices().then((r) => r.buy_links || {}, () => ({} as BuyLinks));
    cached = p;
    void p.then((links) => { if (!Object.keys(links).length && cached === p) cached = null; });
  }
  return cached;
}

export function useBuyLinks(): BuyLinks {
  const [links, setLinks] = useState<BuyLinks>({});
  useEffect(() => {
    let alive = true;
    void loadBuyLinks().then((l) => { if (alive) setLinks(l); });
    return () => { alive = false; };
  }, []);
  return links;
}

function openExternal(url: string) {
  const electron = (window as any).electron;
  if (electron?.openExternal) { void electron.openExternal(url); return; }
  window.open(url, '_blank', 'noopener,noreferrer');
}

/**
 * Открыть товар на GGSEL и подсказать, куда ввести ключ. true — товар открыт: вызывающий
 * переводит покупателя на страницу активации (/redeem), чтобы ключ было куда ввести сразу.
 */
export async function buyOnGGSEL(id: string, title: string, links: BuyLinks, dlg: Dialogs): Promise<boolean> {
  // ссылки нет в загруженном списке — спрашиваем сервер ещё раз (могли добавить только что)
  const url = links[id] || (await loadBuyLinks(true))[id];
  if (!url) {
    await dlg.alert({
      title: 'Скоро в продаже',
      message: `«${title}» скоро появится на GGSEL. Если у вас уже есть ключ активации, введите его в блоке «Коды» на странице Lustre Pro.`,
      tone: 'info',
    });
    return false;
  }
  openExternal(url);
  await dlg.alert({
    title: 'Покупка на GGSEL',
    message: 'Страница товара открылась в браузере. После оплаты GGSEL сразу выдаст ключ вида LST-XXXX-XXXX-XXXX — сейчас откроется страница активации, введите его там.',
    tone: 'info',
  });
  return true;
}
