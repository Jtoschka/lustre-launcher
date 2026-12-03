import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { Fragment, useState, useEffect, type ReactNode } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useConnectivity } from '../../context/ConnectivityContext';
import { openChatWindow } from '../../utils/openChat';
import { LIBRARY_CHANGED_EVENT } from '../../utils/libraryEvents';
import api from '../../api';
import { IconLayoutGrid, IconLock } from '@tabler/icons-react';
import CommentsSection from './CommentsSection';
import { ProfileShowcase } from './ProfileShowcase';
import ProfileAchievementsBlock from './components/ProfileAchievementsBlock';
import { useDialog } from '../../components/Dialogs';
import { PROFILE_THEMES, isCustomThemeId, parseCustomThemeId } from '../../components/profileThemes';
import type { ShopItem } from '../../api/shop';
import { getUserBadges, type UserBadge } from '../../api/badges';
import { type FriendState, parseTags } from './constants';
import ProfileHeader from './components/ProfileHeader';
import ProfileTabs from './components/ProfileTabs';
import ProfileGamesTab from './components/ProfileGamesTab';
import LockedBlock from './components/LockedBlock';
import ProfileInventoryTab from './components/ProfileInventoryTab';
import ProfileBadgesBlock from './components/ProfileBadgesBlock';
import FavoritesBlock from './components/FavoritesBlock';
import CollectionsBlock from '../../components/collections/CollectionsBlock';
import SocialBlock from './components/SocialBlock';
import { ProfileSidebar } from './ProfileSidebar';
import ActivityBlock from './components/ActivityBlock';
import LevelCard from './components/LevelCard';
import { ActivityHeatmap, FavoriteGameCard, PlayerDNA, RecentGames, WeekTop } from './components/DossierBlocks';
import { useProfileSummary } from '../../api/profileSummary';
import { MAIN_BLOCKS, SIDE_BLOCKS, parseLayout, type BlockId } from './profileLayout';
import ProShowcaseBlock from './components/ProShowcaseBlock';
import { Loading } from '../../components/Loading';
import { canModerate } from '../../utils/roles';

const PANEL_HEAD = 'tl-head text-[11px] font-bold text-white mb-3.5';
const PANEL_HEAD_STYLE = { textShadow: 'var(--glow-sm)' };

/** Режим конструктора: профиль рисуется 1:1, но обзор отдаётся холсту с перетаскиванием (LayoutBuilder) */
export type ProfileLayoutEdit = {
  /** несохранённые поля профиля из настроек — поверх загруженных */
  profile: Record<string, unknown>;
  /** blocks — передвигаемые блоки, wall — «Стена», закреплённая внизу */
  /** panel — правая панель профиля (статус и меню, друзья, значки): в конструкторе только для вида */
  renderCanvas: (blocks: Record<BlockId, ReactNode>, wall: ReactNode, panel: ReactNode) => ReactNode;
};

export default function ProfilePage({ layoutEdit }: { layoutEdit?: ProfileLayoutEdit } = {}) {
  const { username } = useParams();
  const { user: currentUser } = useAuth();
  const { offline } = useConnectivity();
  const navigate = useNavigate();
  const dlg = useDialog();

  const [viewedUser, setViewedUser] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [friendState, setFriendState] = useState<FriendState | null>(null);
  const [friendBusy, setFriendBusy] = useState(false);
  const [profileBadges, setProfileBadges] = useState<UserBadge[]>([]);

  // Вкладки профиля: обзор / игры / инвентарь. Игры открываются всем — видна ли библиотека,
  // решает сервер по настройке приватности владельца; инвентарь — для себя и друзей
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = searchParams.get('tab') || 'overview';
  const [library, setLibrary] = useState<any[] | null>(null);
  // библиотека не открылась: закрыта приватностью владельца (текст причины с сервера) или ошибка сети
  const [libraryHidden, setLibraryHidden] = useState('');
  const [inventory, setInventory] = useState<ShopItem[] | null>(null);

  const isOwnProfile = !username || username === currentUser?.username;
  const viewerIsFriend = !!viewedUser?.viewer?.is_friend;
  const canViewContent = isOwnProfile || viewerIsFriend;
  const activeTab = !layoutEdit && ['games', 'inventory'].includes(tab) ? tab : 'overview';

  useEffect(() => {
    setLibrary(null);
    setInventory(null);
  }, [viewedUser?.username]);

  useEffect(() => {
    if (!isOwnProfile) return;
    const onChanged = () => setLibrary(null);
    window.addEventListener(LIBRARY_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(LIBRARY_CHANGED_EVENT, onChanged);
  }, [isOwnProfile]);

  useEffect(() => {
    const name = viewedUser?.username;
    if (!name) return;
    if ((activeTab === 'games' || isOwnProfile) && library === null) {
      const req = isOwnProfile ? api.get('/library/') : api.get(`/library/user/${name}`);
      req.then(r => { setLibraryHidden(''); setLibrary(r.data || []); }).catch((err) => {
        const data = err?.response?.data;
        setLibraryHidden(data?.code === 'library_private' ? (data.error || 'Пользователь скрыл свою библиотеку') : 'Не удалось загрузить библиотеку');
        setLibrary([]);
      });
    }
    if (activeTab === 'inventory' && canViewContent && inventory === null) {
      api.get(`/shop/user/${name}`).then(r => setInventory(r.data || [])).catch(() => setInventory([]));
    }
  }, [activeTab, viewedUser?.username, canViewContent, library, inventory, isOwnProfile]);

  const setTab = (t: string) => {
    const next = new URLSearchParams(searchParams);
    if (t === 'overview') next.delete('tab');
    else next.set('tab', t);
    setSearchParams(next, { replace: true });
  };

  const refreshFriendState = () => {
    if (!viewedUser?.id) return;
    api.get(`/friends/status/${viewedUser.id}`)
      .then(res => setFriendState(res.data))
      .catch(() => setFriendState(null));
  };

  useEffect(() => { refreshFriendState(); }, [viewedUser?.id]);

  // значки владельца открытого профиля; ответ от прежнего профиля отбрасываем
  const viewedId = viewedUser?.id;
  useEffect(() => {
    if (!viewedId) return;
    let current = true;
    getUserBadges(viewedId).then(
      (list) => current && setProfileBadges(list),
      () => current && setProfileBadges([]),
    );
    return () => { current = false; };
  }, [viewedId]);

  const sendFriendRequest = async () => {
    if (!viewedUser?.id || friendBusy) return;
    setFriendBusy(true);
    try {
      await api.post('/friends/request', { friend_id: viewedUser.id });
      refreshFriendState();
    } catch (err: any) {
      await dlg.alert({ title: 'Ошибка', message: err.response?.data?.error || 'Не удалось отправить заявку', danger: true });
    } finally {
      setFriendBusy(false);
    }
  };

  const acceptFriendRequest = async () => {
    if (!friendState?.request_id || friendBusy) return;
    setFriendBusy(true);
    try {
      await api.post('/friends/accept', { request_id: friendState.request_id });
      refreshFriendState();
    } catch (err: any) {
      await dlg.alert({ title: 'Ошибка', message: err.response?.data?.error || 'Не удалось принять заявку', danger: true });
    } finally {
      setFriendBusy(false);
    }
  };

  const removeFriend = async () => {
    if (!viewedUser?.id || friendBusy) return;
    const ok = await dlg.confirm({
      title: 'Удалить из друзей',
      message: `Удалить «${viewedUser.profile?.display_name || viewedUser.username}» из списка друзей?`,
      confirmText: 'Удалить',
      danger: true,
    });
    if (!ok) return;
    setFriendBusy(true);
    try {
      await api.delete('/friends/remove', { data: { friend_id: viewedUser.id } });
      refreshFriendState();
    } catch (err: any) {
      await dlg.alert({ title: 'Ошибка', message: err.response?.data?.error || 'Не удалось удалить из друзей', danger: true });
    } finally {
      setFriendBusy(false);
    }
  };

  useEffect(() => {
    const name = username || currentUser?.username;
    if (!name) return;
    setIsLoading(true);
    api.get(`/user/${name}`)
      .then(({ data }) => setViewedUser(data))
      .catch((err) => {
        if (err.response?.status === 403) setViewedUser({ private: true } as any);
        else if (isOwnProfile && currentUser) setViewedUser(currentUser);
        else navigate('/library');
      })
      .finally(() => setIsLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [username, currentUser, isOwnProfile]);

  // сводка «досье»: сейчас играет, любимая игра, карта активности, ДНК по жанрам
  const summary = useProfileSummary(viewedUser?.username);
  // в конструкторе переходы со страницы отключены — чтобы случайно не уйти из настроек
  const openGame = (gameId: number) => { if (!layoutEdit) navigate(`/games/${gameId}`); };

  if (isLoading) return <Loading />;

  if ((viewedUser as any)?.private) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center px-6 text-left">
        <div className="tl-panel p-8 max-w-sm text-center">
          <IconLock size={40} className="text-accent mx-auto" />
          <h2 className="tl-head text-[13px] font-bold uppercase tracking-[0.14em] text-white mt-4">Профиль скрыт</h2>
          <p className="tl-term text-[16px] tl-muted mt-2">Пользователь ограничил круг лиц, которым виден его профиль.</p>
          <button
            onClick={() => navigate(-1)}
            className="tl-btn ghost mt-5"
          >
            Назад
          </button>
        </div>
      </div>
    );
  }

  const profile = layoutEdit ? { ...viewedUser?.profile, ...layoutEdit.profile } : viewedUser?.profile;
  const privacyViewer = (viewedUser as any)?.viewer;
  const tags = parseTags(profile);
  const themeId = (profile as any)?.theme_id as string | undefined;
  const customTheme = isCustomThemeId(themeId) ? parseCustomThemeId(themeId!) : null;
  const activeTheme = customTheme
    ? { id: themeId!, name: 'Своя палитра', color: customTheme.accent, ambient: '', overlay: undefined as string | undefined }
    : PROFILE_THEMES.find(t => t.id === themeId) || PROFILE_THEMES[0];

  return (
    <div className="relative pb-20 overflow-x-hidden text-left">
      <div className="max-w-[1680px] mx-auto px-6 pt-8">

        <ProfileHeader
          profile={profile}
          activeTheme={activeTheme}
          isOwnProfile={isOwnProfile}
          friendState={friendState}
          friendBusy={friendBusy}
          privacyViewer={privacyViewer}
          onEditProfile={() => { if (!layoutEdit) navigate('/profile/edit'); }}
          onRemoveFriend={removeFriend}
          onAcceptFriendRequest={acceptFriendRequest}
          onSendFriendRequest={sendFriendRequest}
          onMessage={() => viewedUser?.id && openChatWindow(viewedUser.id)}
          canMessage={!offline && !!viewedUser?.id}
          tags={tags}
          memberSince={viewedUser?.member_since}
          onlineStatus={viewedUser?.online_status}
          username={viewedUser?.username}
          userId={viewedUser?.id}
          stats={viewedUser?.stats}
          summary={summary}
          onOpenGame={openGame}
          tabs={(
            <ProfileTabs
              activeTab={activeTab}
              onSelect={layoutEdit ? () => {} : setTab}
              counts={{ games: viewedUser?.stats?.games }}
              aside={isOwnProfile && !layoutEdit ? (
                <button type="button" onClick={() => navigate('/profile/edit?tab=layout')} className="tl-btn ghost !py-1.5" title="Расставить блоки профиля в конструкторе">
                  <IconLayoutGrid size={13} /> Конструктор
                </button>
              ) : null}
            />
          )}
        >
          {/* КОНТЕНТ */}
          <div className="mt-6 flex flex-col gap-0">
            {activeTab === 'overview' && (() => {
              // Блоки обзора: один набор и для стандартного вида, и для раскладки игрока (profileLayout.ts)
              // «Стена» закреплена: всегда последняя на странице, во всю ширину, в раскладке не участвует
              const wall = viewedUser ? <CommentsSection profileId={viewedUser.id} canDelete={isOwnProfile || canModerate(currentUser?.role)} /> : null;
              const pinnedWall = wall ? <div className="mt-[22px]">{wall}</div> : null;

              const blocks: Record<BlockId, ReactNode> = {
                games: summary && !summary.hidden && (summary.favorite || !!summary.week_top?.length || !!summary.recent?.length) ? (
                  <div className="grid grid-cols-1 gap-[22px] md:grid-cols-5">
                    {summary.favorite && (
                      <div className="md:col-span-3">
                        <FavoriteGameCard game={summary.favorite} onOpen={openGame} />
                      </div>
                    )}
                    <div className={summary.favorite ? 'md:col-span-2' : 'md:col-span-5'}>
                      {summary.week_top?.length
                        ? <WeekTop games={summary.week_top} onOpen={openGame} />
                        : <RecentGames games={summary.recent || []} onOpen={openGame} />}
                    </div>
                  </div>
                ) : null,
                heatmap: summary?.heatmap ? <ActivityHeatmap heatmap={summary.heatmap} /> : null,
                pro: viewedUser && profile?.is_pro ? <ProShowcaseBlock username={viewedUser.username} onGameClick={openGame} /> : null,
                achievements: viewedUser ? <ProfileAchievementsBlock userId={viewedUser.id} onGameClick={openGame} /> : null,
                showcases: <ProfileShowcase profile={profile} userId={viewedUser?.id} username={viewedUser?.username} />,
                favorites: isOwnProfile ? <FavoritesBlock library={library} isOwnProfile={isOwnProfile} onGameClick={openGame} /> : null,
                collections: viewedUser ? <CollectionsBlock username={viewedUser.username} isOwnProfile={isOwnProfile} onGameClick={openGame} /> : null,
                feed: viewedUser ? <ActivityBlock username={viewedUser.username} isOwnProfile={isOwnProfile} /> : null,
                about: (
                  <section className="tl-panel relative p-[22px]">
                    <span aria-hidden className="tl-pixel pointer-events-none absolute left-3 top-1 text-[52px] leading-none text-[var(--cyan2)] opacity-25">“</span>
                    <h3 className={PANEL_HEAD} style={PANEL_HEAD_STYLE}>О СЕБЕ</h3>
                    <p className="tl-wrap tl-term text-[18px] leading-[1.45] text-pearl/85">
                      {profile?.bio || 'Пока ничего не рассказано о себе.'}
                    </p>
                    <LevelCard profile={profile} activeTheme={activeTheme} />
                  </section>
                ),
                dna: summary?.dna?.length ? <PlayerDNA dna={summary.dna} /> : null,
              };

              // Правая панель: статус и меню, друзья, значки — в раскладку не входит, стоит справа всегда
              const social = viewedUser ? <SocialBlock userId={viewedUser.id} isOwnProfile={isOwnProfile} /> : null;
              const badges = <ProfileBadgesBlock profileBadges={profileBadges} isOwnProfile={isOwnProfile} onViewAll={() => navigate('/profile/badges')} />;
              const panel = <><ProfileSidebar />{social}{badges}</>;

              if (layoutEdit) return layoutEdit.renderCanvas(blocks, wall, panel);

              // Своя раскладка игрока: ряды из конструктора, в ряду до трёх блоков поровну.
              // На узком окне блоки ряда переносятся друг под друга (flex-wrap).
              const custom = parseLayout(profile?.profile_layout);
              if (custom) {
                return (
                  <>
                  <div className="flex flex-wrap items-start gap-[22px]">
                  <div className="flex min-w-0 flex-[999_1_620px] flex-col gap-[22px]">
                    {custom.map((row) => {
                      const shown = row.filter((id) => blocks[id]);
                      if (!shown.length) return null;
                      return (
                        <div key={row.join('|')} className="flex flex-wrap items-start gap-[22px] empty:hidden">
                          {shown.map((id) => (
                            // пустая обёртка (блок без данных) скрывается, чтобы не было пустой клетки
                            <div key={id} className="min-w-0 flex-[1_1_340px] empty:hidden">{blocks[id]}</div>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                  <aside className="flex min-w-0 flex-[1_1_380px] flex-col gap-[22px]">{panel}</aside>
                  </div>
                  {pinnedWall}
                  </>
                );
              }

              // Стандартный вид: основная колонка (во что играет → активность → достижения) и боковая, ниже — стена
              return (
                <>
                <div className="flex flex-wrap items-start gap-[22px]">
                  <main className="flex min-w-0 flex-[999_1_620px] flex-col gap-[22px]">
                    {MAIN_BLOCKS.map((id) => <Fragment key={id}>{blocks[id]}</Fragment>)}
                  </main>
                  <aside className="flex min-w-0 flex-[1_1_380px] flex-col gap-[22px]">
                    <ProfileSidebar />
                    {SIDE_BLOCKS.map((id) => <Fragment key={id}>{blocks[id]}</Fragment>)}
                    {/* друзья и значки — часть правой панели, в конструктор не входят */}
                    {social}
                    {badges}
                  </aside>
                </div>
                {pinnedWall}
                </>
              );
            })()}

            {activeTab === 'games' && (
              <ProfileGamesTab library={library} hiddenReason={libraryHidden} onGameClick={(gameId) => navigate(`/games/${gameId}`)} />
            )}

            {activeTab === 'inventory' && (canViewContent
              ? <ProfileInventoryTab inventory={inventory} viewedUser={viewedUser} />
              : <LockedBlock text="Инвентарь виден только друзьям пользователя" />)}
          </div>
        </ProfileHeader>

        <footer className="tl-footer">
          <div className="status">SYSTEM STATUS: <b>UNSTABLE</b><br />BUT YOU GOT THIS ◆</div>
          <div className="left">
            <span className="keep">KEEP GOING.EXE</span>
            <div className="tl-barcode">
              {Array.from({ length: 20 }).map((_, i) => <i key={i} />)}
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}
