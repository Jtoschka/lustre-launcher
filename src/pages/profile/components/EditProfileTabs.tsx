import {
  IconUserCircle, IconSettings, IconShield, IconPalette, IconLayoutGrid,
} from '@tabler/icons-react';
import { useAuth } from '../../../context/AuthContext';

// Вкладки настроек профиля — по задачам игрока: кто я (основное), как выгляжу (оформление),
// что показывает моя страница (витрины и раскладка), кто что видит (приватность), вход и удаление (аккаунт).
export type Tab = 'profile' | 'look' | 'page' | 'privacy' | 'account';

export const TAB_INFO: Record<Tab, { label: string; hint: string; icon: typeof IconUserCircle }> = {
  profile: { label: 'Основное', hint: 'Имя, о себе, титулы', icon: IconUserCircle },
  look: { label: 'Оформление', hint: 'Аватар, рамка, баннер, ник, тема', icon: IconPalette },
  page: { label: 'Страница профиля', hint: 'Витрины и расположение блоков', icon: IconLayoutGrid },
  privacy: { label: 'Приватность', hint: 'Кто видит профиль и пишет вам', icon: IconShield },
  account: { label: 'Аккаунт', hint: 'Вход, почта, удаление', icon: IconSettings },
};

const ORDER: Tab[] = ['profile', 'look', 'page', 'privacy', 'account'];

type EditProfileTabsProps = {
  activeTab: Tab;
  setActiveTab: (t: Tab) => void;
};

export default function EditProfileTabs({ activeTab, setActiveTab }: EditProfileTabsProps) {
  const { user } = useAuth();

  return (
    <aside className="tl-panel self-start lg:sticky lg:top-24">
      <div className="flex items-center gap-2.5 border-b border-[var(--line)] p-3.5">
        <img
          src={user?.profile?.avatar_url || `https://api.dicebear.com/7.x/avataaars/svg?seed=${user?.username}`}
          alt=""
          className="h-10 w-10 shrink-0 border border-[var(--line-2)] object-cover"
        />
        <div className="min-w-0 flex-1">
          <div className="tl-head truncate text-[10px] font-bold uppercase tracking-[0.06em] text-white">
            {user?.profile?.display_name || user?.username}
          </div>
          <div className="tl-term truncate text-[14px] tl-muted">@{user?.username}</div>
        </div>
      </div>
      <nav className="flex flex-col py-2" aria-label="Разделы настроек профиля">
        {ORDER.map((id) => {
          const { label, hint, icon: Icon } = TAB_INFO[id];
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              aria-current={active ? 'page' : undefined}
              className={`flex w-full items-start gap-2.5 border-l-[3px] px-3.5 py-2.5 text-left transition-colors ${
                active ? 'border-accent bg-[rgb(var(--accent-rgb)/.14)]' : 'border-transparent hover:bg-[rgb(var(--accent-rgb)/.07)]'
              }`}
            >
              <Icon size={16} className={`mt-0.5 shrink-0 ${active ? 'text-accent' : 'text-[var(--muted)]'}`} />
              <span className="min-w-0">
                <span className={`tl-head block text-[10px] font-bold uppercase tracking-[0.1em] ${active ? 'text-accent' : 'text-pearl/85'}`}>{label}</span>
                <span className="tl-term block text-[13px] leading-tight text-[var(--muted-2)]">{hint}</span>
              </span>
            </button>
          );
        })}
      </nav>
    </aside>
  );
}
