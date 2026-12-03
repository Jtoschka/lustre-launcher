import { IconLock } from '@tabler/icons-react';

/** Раздел профиля закрыт: библиотека скрыта владельцем, инвентарь виден только друзьям и т. п. */
export default function LockedBlock({ text }: { text: string }) {
  return (
    <div className="flex justify-center py-12">
      <div className="tl-panel max-w-sm p-8 text-center">
        <IconLock size={36} className="mx-auto text-accent" />
        <p className="tl-head mt-4 text-[12px] font-bold uppercase tracking-[0.14em] text-white">Раздел недоступен</p>
        <p className="tl-term mt-2 text-[16px] tl-muted">{text}</p>
      </div>
    </div>
  );
}
