// Точки подключения для закрытых модулей официальной сборки (см. src/admin.ts).
// Открытый код только объявляет места, куда модуль может встроить свой блок, и
// преобразование ссылок на установщик. Без модуля всё это — пустые места и
// ссылки как есть.
import { createElement, type FC } from 'react';

export type SlotName =
  | 'layout'            // невидимые слушатели и уведомления внутри основного интерфейса
  | 'register-form'     // дополнительные поля формы регистрации
  | 'subscriptions-top'; // блок над вступлением страницы Lustre Pro

const slots = new Map<SlotName, FC>();

/** Модуль регистрирует компонент для места (вызывается до первого рендера) */
export function registerSlot(name: SlotName, component: FC) {
  slots.set(name, component);
}

/** Место для блока модуля; без модуля ничего не рисует */
export function Slot({ name }: { name: SlotName }) {
  const C = slots.get(name);
  return C ? createElement(C) : null;
}

type UrlDecorator = (url: string) => string;
let downloadDecorator: UrlDecorator = (url) => url;

/** Модуль может дополнить ссылку на установщик своими параметрами */
export function setDownloadUrlDecorator(fn: UrlDecorator) {
  downloadDecorator = fn;
}

export function decorateDownloadUrl(url: string): string {
  try {
    return downloadDecorator(url);
  } catch {
    return url;
  }
}

/** Событие входа в аккаунт (и смены аккаунта) — для модулей, которым нужно что-то сделать после входа */
export const SIGNED_IN_EVENT = 'lustre:signed-in';
export type SignedInDetail = { id: number; created_at?: string };
