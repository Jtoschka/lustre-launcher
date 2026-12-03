// Обновление только текущей страницы: кнопка ⟳ в навигации пересоздаёт содержимое страницы
// (она заново загружает свои данные), не трогая остальной лаунчер — звонок, загрузки, чаты и
// окно остаются как есть. F5 по-прежнему перезагружает лаунчер целиком.
import { useEffect, useState } from 'react';

const EVENT = 'lustre:page-refresh';

export function refreshPage() {
  window.dispatchEvent(new Event(EVENT));
}

/** Ключ содержимого страницы: меняется при каждом обновлении — React пересоздаёт страницу */
export function usePageRefreshKey(): number {
  const [key, setKey] = useState(0);
  useEffect(() => {
    const on = () => setKey((k) => k + 1);
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
  return key;
}
