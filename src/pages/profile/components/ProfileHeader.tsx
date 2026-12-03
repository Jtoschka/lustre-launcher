import type { ReactNode } from 'react';
import { IconEdit, IconUserPlus, IconMessage, IconUserCheck, IconClock, IconUserMinus, IconLock, IconPlayerPlayFilled } from '@tabler/icons-react';
import AvatarFrame from '../../../components/AvatarFrame';
import ProBadge from '../../../components/ProBadge';
import { proNick } from '../../../utils/proNick';
import type { ProfileTheme } from '../../../components/profileThemes';
import { type FriendState, type ProfileTag, levelProgress } from '../constants';
import VerifiedBadge from '../../../components/VerifiedBadge';
import type { ProfileSummary } from '../../../api/profileSummary';
import { playtimeHours } from '../../../utils/playtime';

// Шапка профиля — «досье игрока»: аватар с кольцом уровня → имя, статус, титулы → кнопки действий
// сразу под именем; справа — что игрок делает сейчас и главные числа. Порядок чтения сверху вниз
// и слева направо: кто это, что можно сделать, чем он живёт.

type ProfileHeaderProps = {
  profile: any;
  activeTheme: ProfileTheme;
  isOwnProfile: boolean;
  friendState: FriendState | null;
  friendBusy: boolean;
  privacyViewer: any;
  onEditProfile: () => void;
  onRemoveFriend: () => void;
  onAcceptFriendRequest: () => void;
  onSendFriendRequest: () => void;
  onMessage: () => void;
  canMessage?: boolean;
  tags?: ProfileTag[];
  memberSince?: string;
  onlineStatus?: string;
  username?: string;
  userId?: number;
  /** статистика профиля (GET /user/:name → stats) */
  stats?: { games?: number; achievements?: number; friends?: number; playtime_ms?: number };
  summary?: ProfileSummary | null;
  onOpenGame?: (gameId: number) => void;
  tabs?: ReactNode;
  children?: ReactNode;
};

const nf = (n?: number) => new Intl.NumberFormat('ru-RU').format(n || 0);
const hours = (ms?: number) => nf(playtimeHours(ms));

export default function ProfileHeader({
  profile,
  activeTheme,
  isOwnProfile,
  friendState,
  friendBusy,
  privacyViewer,
  onEditProfile,
  onRemoveFriend,
  onAcceptFriendRequest,
  onSendFriendRequest,
  onMessage,
  canMessage = true,
  tags,
  memberSince,
  onlineStatus,
  username,
  userId,
  stats,
  summary,
  onOpenGame,
  tabs,
  children,
}: ProfileHeaderProps) {
  const isAway = onlineStatus === 'away';
  const isOnline = onlineStatus === 'online' || isAway;
  const memberSinceText = memberSince
    ? new Date(memberSince).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })
    : '';
  const lvl = levelProgress(Number(profile?.xp || 0));
  const handle = username || profile?.username || 'anon';
  const serial = userId ? `#${String(userId).padStart(4, '0')}` : '';
  const nick = proNick(profile);
  const playing = summary?.now_playing;
  const ring = `conic-gradient(rgb(var(--accent-rgb)) 0 ${lvl.percent}%, rgba(255,255,255,.09) ${lvl.percent}% 100%)`;

  const numbers = [
    { v: hours(stats?.playtime_ms), l: 'часов' },
    { v: nf(stats?.games), l: 'игр' },
    { v: nf(stats?.achievements), l: 'значков' },
    { v: nf(stats?.friends), l: 'друзей' },
  ];

  return (
    <>
      <section className="tl-panel relative flex min-h-[300px] flex-col overflow-hidden">
        {/* баннер на всю шапку: картинка игрока, поверх — затемнение и строки развёртки */}
        <div aria-hidden className="absolute inset-0">
          {profile?.banner_url ? (
            <img src={profile.banner_url} alt="" className="h-full w-full object-cover opacity-55" />
          ) : (
            <div className="h-full w-full" style={{ background: 'radial-gradient(900px 380px at 80% 0%, rgba(131,56,236,.5), transparent 65%), radial-gradient(700px 320px at 10% 100%, rgb(var(--accent-rgb)/.3), transparent 70%), linear-gradient(120deg, #140a24, #060309 65%)' }} />
          )}
          <div className="absolute inset-0" style={{ background: 'linear-gradient(90deg, rgba(6,3,9,.92) 0%, rgba(6,3,9,.7) 55%, rgba(6,3,9,.55) 100%)' }} />
          <div className="profile-scan absolute inset-0" />
        </div>

        <div className="relative mt-auto px-6 pb-6 pt-5 md:px-8">
          {/* служебная строка */}
          <div className="tl-term flex flex-wrap items-center gap-x-5 gap-y-1 text-[16px] tracking-[.06em] tl-muted">
            <span>// PLAYER DOSSIER {serial}</span>
            {memberSinceText && <span>в Lustre с {memberSinceText}</span>}
            {profile?.is_pro && (
              // анимации — .dossier-pro в fx.css: перелив золота, мерцающая звезда, редкий глитч и блик
              <span className="dossier-pro ml-auto" title="Lustre Pro">
                <span className="dossier-pro__star" aria-hidden>★</span>
                <span className="dossier-pro__text" data-text="LUSTRE PRO">LUSTRE PRO</span>
              </span>
            )}
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-x-8 gap-y-6">
            {/* аватар с кольцом уровня */}
            <div className="relative shrink-0" style={{ width: 168, height: 168 }} title={`Уровень ${lvl.level}: ${lvl.current} / ${lvl.goal} XP`}>
              <div aria-hidden className="absolute inset-0 rounded-full" style={{ background: ring, WebkitMask: 'radial-gradient(circle, transparent 73px, #000 74px, #000 83px, transparent 84px)', mask: 'radial-gradient(circle, transparent 73px, #000 74px, #000 83px, transparent 84px)' }} />
              <div className="absolute inset-0 flex items-center justify-center">
                <AvatarFrame avatarUrl={profile?.avatar_url} frameId={profile?.frame_id} frameUrl={profile?.avatar_frame_url} size="xl" isPro={!!profile?.is_pro} />
              </div>
              <span className="tl-pixel absolute bottom-0 left-1/2 z-40 -translate-x-1/2 whitespace-nowrap px-2.5 py-0.5 text-[12px] text-[#0b0210]" style={{ background: 'rgb(var(--accent-rgb))', boxShadow: 'var(--glow)' }}>
                LV {lvl.level} · {lvl.percent}%
              </span>
            </div>

            {/* имя → статус → титулы → действия */}
            <div className="flex min-w-[260px] flex-[1_1_420px] flex-col gap-3">
              <h1 className="tl-pixel flex flex-wrap items-center gap-3 text-[26px] leading-tight text-white md:text-[32px]">
                <span className={nick.className} style={profile?.is_pro ? nick.style : { textShadow: 'var(--glow)' }}>
                  {profile?.display_name || 'Новый игрок'}
                </span>
                {profile?.verified && <VerifiedBadge size={20} />}
                {profile?.is_pro && <ProBadge size="md" />}
              </h1>
              <div className="tl-term flex flex-wrap items-center gap-x-3 gap-y-1 text-[18px] tl-muted">
                <span>@{handle}</span>
                <span className={`inline-flex items-center gap-1.5 ${isAway ? 'text-amber-300' : isOnline ? 'text-emerald-400' : ''}`}>
                  <span className={`h-2 w-2 ${isAway ? 'bg-amber-300' : isOnline ? 'animate-pulse bg-emerald-400' : 'bg-[var(--muted-2)]'}`} />
                  {isAway ? 'нет на месте' : isOnline ? 'в сети' : 'не в сети'}
                </span>
              </div>
              {!!tags?.length && (
                <div className="flex flex-wrap gap-2">
                  {tags.map((t, i) => {
                    const color = t.color || activeTheme.color;
                    return (
                      <span
                        key={`${t.text}-${i}`}
                        className="tl-head px-3 py-1 text-[11px] font-bold uppercase tracking-[.12em]"
                        style={{ color, border: `1px solid ${color}aa`, background: `${color}1f`, clipPath: 'polygon(7px 0, 100% 0, calc(100% - 7px) 100%, 0 100%)' }}
                      >
                        {t.text}
                      </span>
                    );
                  })}
                </div>
              )}

              <div className="mt-1 flex flex-wrap gap-2.5">
                {isOwnProfile ? (
                  <button onClick={onEditProfile} className="tl-btn solid h-11">
                    <IconEdit size={15} /> Редактировать профиль
                  </button>
                ) : friendState?.status === 'accepted' ? (
                  <>
                    <span className="tl-btn ghost h-11 cursor-default"><IconUserCheck size={15} /> В друзьях</span>
                    <button onClick={onRemoveFriend} disabled={friendBusy} className="tl-btn ghost h-11" title="Удалить из друзей" aria-label="Удалить из друзей">
                      <IconUserMinus size={15} />
                    </button>
                  </>
                ) : friendState?.status === 'pending_out' ? (
                  <span className="tl-btn ghost h-11 cursor-default"><IconClock size={15} /> Заявка отправлена</span>
                ) : friendState?.status === 'pending_in' ? (
                  <button onClick={onAcceptFriendRequest} disabled={friendBusy} className="tl-btn solid h-11"><IconUserCheck size={15} /> Принять заявку</button>
                ) : privacyViewer && privacyViewer.can_friend_request === false ? (
                  <span className="tl-btn ghost h-11 cursor-default"><IconLock size={15} /> Заявки закрыты</span>
                ) : (
                  <button onClick={onSendFriendRequest} disabled={friendBusy} className="tl-btn solid h-11"><IconUserPlus size={15} /> В друзья</button>
                )}
                {!isOwnProfile && (
                  <button
                    onClick={onMessage}
                    disabled={!canMessage}
                    title={canMessage ? 'Написать сообщение' : 'Недоступно в автономном режиме'}
                    className="tl-btn h-11"
                  >
                    <IconMessage size={15} /> Написать
                  </button>
                )}
              </div>
            </div>

            {/* справа: что делает сейчас + главные числа */}
            <div className="flex min-w-[280px] flex-[0_1_380px] flex-col gap-2.5">
              {playing && (
                <button
                  type="button"
                  onClick={() => playing.game_id && onOpenGame?.(playing.game_id)}
                  disabled={!playing.game_id}
                  className="flex items-center gap-3 border border-emerald-400/50 bg-[rgba(6,20,14,.75)] px-3 py-2.5 text-left transition-colors enabled:hover:border-emerald-400"
                >
                  {playing.cover
                    ? <img src={playing.cover} alt="" className="aspect-[460/215] w-20 shrink-0 object-cover" />
                    : <span className="flex h-9 w-20 shrink-0 items-center justify-center bg-emerald-400/10 text-emerald-400"><IconPlayerPlayFilled size={16} /></span>}
                  <span className="min-w-0">
                    <span className="tl-term block text-[15px] text-emerald-400">▶ СЕЙЧАС ИГРАЕТ</span>
                    <span className="block truncate text-[14px] font-bold text-white">{playing.title}</span>
                  </span>
                </button>
              )}
              <div className="grid grid-cols-4 border border-[var(--line)] bg-[rgba(15,10,23,.8)]">
                {numbers.map((n, i) => (
                  <div key={n.l} className={`px-1.5 py-3 text-center ${i < 3 ? 'border-r border-[var(--line)]' : ''}`}>
                    <p className="tl-pixel text-[20px] leading-none text-white" style={{ textShadow: 'var(--glow-sm)' }}>{n.v}</p>
                    <p className="tl-term mt-1.5 text-[14px] tl-muted">{n.l}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {tabs}

      {children}
    </>
  );
}
