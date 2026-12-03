import { IconCrown } from '@tabler/icons-react';

// Плашка Lustre Pro в шапке с глитч-анимацией (стили — .nav-pro в fx.css).
// active — подписка действует (золотая, «живая»); offer — без подписки или гость (зовёт оформить).

export default function NavProChip({ variant, label, onClick, ariaLabel }: {
  variant: 'active' | 'offer';
  label: string;
  onClick: () => void;
  ariaLabel?: string;
}) {
  return (
    <button type="button" onClick={onClick} aria-label={ariaLabel || label} className={`nav-pro nav-pro--${variant} max-sm:hidden`}>
      <span className="nav-pro__scan" aria-hidden />
      <IconCrown size={12} strokeWidth={2.4} className="nav-pro__icon" />
      <span className="nav-pro__text" data-text={label}>{label}</span>
    </button>
  );
}
