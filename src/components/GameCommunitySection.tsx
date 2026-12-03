import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { IconLock, IconMessage2, IconPlus, IconTools, IconUsers, IconChevronRight } from '@tabler/icons-react';
import {
  getCommunities, getDiscussions, getWorkshopFeed,
  type Community, type DiscussionItem, type FeedWorkshopItem,
} from '../api/community';

const LIMIT = { communities: 4, discussions: 5, mods: 4 };

type Data = { communities: Community[]; discussions: DiscussionItem[]; mods: FeedWorkshopItem[] };

/** Заголовок колонки со ссылкой «Все» */
function Head({ icon, title, onAll }: { icon: ReactNode; title: string; onAll?: () => void }) {
  return (
    <div className="mb-3 flex items-center gap-2">
      <span className="text-accent">{icon}</span>
      <h3 className="tl-head text-[11px] font-bold uppercase tracking-[.14em] text-white">{title}</h3>
      {onAll && (
        <button type="button" onClick={onAll} className="ml-auto flex items-center gap-0.5 tl-head text-[9px] font-bold uppercase tracking-[.14em] text-[var(--muted)] hover:text-accent">
          Все <IconChevronRight size={12} />
        </button>
      )}
    </div>
  );
}

const Empty = ({ text }: { text: string }) => <p className="tl-term py-4 text-[15px] text-[var(--muted-2)]">{text}</p>;

/**
 * Блок «Сообщество» на странице игры (каталог и библиотека): самые многочисленные сообщества
 * по игре, активные обсуждения в них и свежие моды из их мастерских.
 */
export default function GameCommunitySection({ gameId, gameTitle }: { gameId: number; gameTitle: string }) {
  const navigate = useNavigate();
  const [data, setData] = useState<Data | null>(null);

  useEffect(() => {
    if (!gameId) return;
    let alive = true;
    setData(null);
    Promise.all([
      getCommunities({ game_id: gameId, limit: LIMIT.communities }).catch(() => [] as Community[]),
      getDiscussions({ game_id: gameId, sort: 'comments', limit: LIMIT.discussions, offset: 0 }).then((r) => r.items).catch(() => [] as DiscussionItem[]),
      getWorkshopFeed(undefined, { game_id: gameId, limit: LIMIT.mods }).catch(() => [] as FeedWorkshopItem[]),
    ]).then(([communities, discussions, mods]) => alive && setData({ communities, discussions, mods }));
    return () => { alive = false; };
  }, [gameId]);

  if (!data) return <div className="tl-panel h-40 animate-pulse" />;

  const nothing = !data.communities.length && !data.discussions.length && !data.mods.length;
  if (nothing) {
    return (
      <section className="tl-panel flex flex-wrap items-center gap-4 p-5">
        <IconUsers size={22} className="text-accent" />
        <div className="min-w-0 flex-1">
          <p className="tl-head text-[11px] font-bold uppercase tracking-[.14em] text-white">Сообщество</p>
          <p className="tl-term mt-1 text-[15px] tl-muted">По «{gameTitle}» пока нет сообществ — создайте первое: обсуждения, моды и голосовые каналы.</p>
        </div>
        <button type="button" onClick={() => navigate('/community/create')} className="tl-btn ghost"><IconPlus size={14} /> Создать сообщество</button>
      </section>
    );
  }

  const discussionsUrl = `/community/discussions?game_id=${gameId}&game=${encodeURIComponent(gameTitle)}`;

  return (
    <section className="space-y-4">
      <div className="tl-sec-head">
        <span className="bar" />
        <h2>СООБЩЕСТВО</h2>
        <span className="line" />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="tl-panel p-4">
          <Head icon={<IconUsers size={15} />} title="Популярные сообщества" onAll={() => navigate('/community')} />
          {data.communities.length === 0 ? <Empty text="Сообществ пока нет" /> : (
            <div className="space-y-2">
              {data.communities.map((c) => {
                const cover = c.cover_url || c.game?.header_image;
                return (
                  <button key={c.ID} type="button" onClick={() => navigate(`/community/${c.ID}`)} className="group flex w-full items-center gap-3 text-left">
                    {cover
                      ? <img src={cover} alt="" loading="lazy" className="h-10 w-16 shrink-0 border border-[var(--line)] object-cover" />
                      : <span className="h-10 w-16 shrink-0 border border-[var(--line)] bg-gradient-to-br from-violet/30 to-accent/20" />}
                    <span className="min-w-0 flex-1">
                      <span className="tl-head flex items-center gap-1.5 truncate text-[10px] font-bold text-white group-hover:text-accent">
                        {c.is_private && <IconLock size={10} className="shrink-0" />}{c.name}
                      </span>
                      <span className="tl-term text-[14px] tl-muted">{c.members_count} участн.{c.is_member ? ' · вы участник' : ''}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="tl-panel p-4">
          <Head icon={<IconMessage2 size={15} />} title="Обсуждения" onAll={() => navigate(discussionsUrl)} />
          {data.discussions.length === 0 ? <Empty text="Обсуждений пока нет" /> : (
            <div className="space-y-2.5">
              {data.discussions.map((d) => (
                <button
                  key={d.post.ID}
                  type="button"
                  onClick={() => navigate(`/community/${d.community.id}/post/${d.post.ID}`)}
                  className="group block w-full text-left"
                >
                  <span className="tl-head block truncate text-[10px] font-bold text-white group-hover:text-accent">{d.post.title}</span>
                  <span className="tl-term flex gap-2 text-[14px] tl-muted">
                    <span className="truncate">{d.community.name}</span>
                    <span className="shrink-0">· {d.comments_count} отв.</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="tl-panel p-4">
          <Head icon={<IconTools size={15} />} title="Моды" onAll={() => navigate('/community?tab=workshop')} />
          {data.mods.length === 0 ? <Empty text="Модов пока нет" /> : (
            <div className="grid grid-cols-2 gap-2">
              {data.mods.map((m) => (
                <button key={m.ID} type="button" onClick={() => navigate(`/community/workshop/${m.ID}`)} className="group text-left">
                  {m.image_url
                    ? <img src={m.image_url} alt="" loading="lazy" className="aspect-video w-full border border-[var(--line)] object-cover" />
                    : <span className="flex aspect-video w-full items-center justify-center border border-[var(--line)] bg-[var(--panel2)] text-[var(--muted-2)]"><IconTools size={18} /></span>}
                  <span className="tl-head mt-1 block truncate text-[9px] font-bold text-white group-hover:text-accent">{m.title}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
