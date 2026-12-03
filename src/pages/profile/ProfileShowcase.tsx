import { useEffect, useState, type ComponentType } from 'react';
import { IconAward, IconCalendar, IconChartBar, IconCrown, IconDeviceGamepad, IconPhoto, IconStar, IconTrophy } from '@tabler/icons-react';
import { formatPlaytime } from '../../utils/playtime';
import api from '../../api';
import { getUserBadges, type UserBadge } from '../../api/badges';
import BadgeEmblem from '../../components/BadgeEmblem';
import { parseShowcases, type Showcase } from './constants';

type FavGame = { title: string; header_image?: string; banner_url?: string; developer?: string; release_date?: string };

const MAX_BADGES = 8;

function Hint({ children }: { children: string }) {
  return <p className="tl-head py-6 text-center text-[10px] uppercase tracking-[0.14em] text-[var(--muted-2)]">{children}</p>;
}

/** Витрина «Редкие достижения»: до восьми полученных значков пользователя */
function BadgesShelf({ userId }: { userId?: number }) {
  const [list, setList] = useState<UserBadge[] | null>(null);

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    getUserBadges(userId).then((b) => alive && setList(b), () => alive && setList([]));
    return () => { alive = false; };
  }, [userId]);

  if (!list) {
    return (
      <div className="grid grid-cols-4 gap-3 sm:grid-cols-8">
        {Array.from({ length: 4 }, (_, i) => <div key={i} className="aspect-square animate-pulse border border-[var(--line)] bg-[rgb(var(--accent-rgb)/.03)]" />)}
      </div>
    );
  }
  if (list.length === 0) return <Hint>Награды пока не получены</Hint>;

  return (
    <div className="grid grid-cols-4 gap-3 sm:grid-cols-6 lg:grid-cols-8">
      {list.slice(0, MAX_BADGES).map(({ ID, badge }) => (
        <div key={ID} title={`${badge?.name} — ${badge?.description}`} className="flex aspect-square cursor-default items-center justify-center transition-transform hover:scale-110">
          <BadgeEmblem code={badge?.code} rarity={badge?.rarity} size={52} />
        </div>
      ))}
    </div>
  );
}

/** Витрина «Любимая игра»: карточка игры по id из настроек витрины */
function FavoriteGame({ gameId }: { gameId: number }) {
  const [game, setGame] = useState<FavGame | null>(null);
  const [pending, setPending] = useState(!!gameId);

  useEffect(() => {
    if (!gameId) { setGame(null); setPending(false); return; }
    let alive = true;
    setPending(true);
    api.get<FavGame>(`/games/${gameId}`)
      .then((res) => alive && setGame(res.data), () => alive && setGame(null))
      .finally(() => alive && setPending(false));
    return () => { alive = false; };
  }, [gameId]);

  if (pending) return <div className="h-24 animate-pulse border border-[var(--line)] bg-[rgb(var(--accent-rgb)/.03)]" />;
  if (!game) return <Hint>Игра не выбрана</Hint>;

  return (
    <div className="tl-gcard max-w-md">
      <div className="thumb"><img src={game.header_image || game.banner_url} alt={game.title} draggable={false} /></div>
      <div className="body">
        <h3 className="truncate">{game.title}</h3>
        <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
          {game.developer && <span className="tl-term truncate text-[14px] tl-muted">{game.developer}</span>}
          {game.release_date && (
            <span className="tl-term flex items-center gap-1.5 text-[14px] tl-muted">
              <IconCalendar size={12} /> {new Date(game.release_date).toLocaleDateString('ru-RU')}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------- Витрины Lustre Pro (данные — GET /pro-showcase/:username) ----------

type ProData = {
  enabled: boolean; hidden?: boolean; total_ms?: number; week_ms?: number; games_played?: number; achievements?: number;
  top_games?: { game_id: number; title: string; cover: string; playtime_ms: number }[];
  rare?: { game_id: number; title: string; display_name: string; description: string; icon: string; global_percent: number }[];
};
const proCache = new Map<string, Promise<ProData | null>>();
function useProData(username?: string): ProData | null | undefined {
  const [d, setD] = useState<ProData | null | undefined>(undefined);
  useEffect(() => {
    if (!username) return;
    let alive = true;
    if (!proCache.has(username)) {
      const p = api.get<ProData>(`/pro-showcase/${encodeURIComponent(username)}`).then((r) => r.data, () => null);
      proCache.set(username, p);
      setTimeout(() => proCache.delete(username), 60_000);
    }
    void proCache.get(username)!.then((v) => { if (alive) setD(v); });
    return () => { alive = false; };
  }, [username]);
  return d;
}

function ProHidden({ data }: { data: ProData | null | undefined }) {
  if (data === undefined) return <div className="h-20 animate-pulse border border-[var(--line)] bg-[rgb(var(--accent-rgb)/.03)]" />;
  return <Hint>{data?.hidden ? 'Статистика скрыта настройками приватности' : 'Пока нет данных'}</Hint>;
}

function ProStats({ username }: { username?: string }) {
  const d = useProData(username);
  if (!d?.enabled || d.hidden) return <ProHidden data={d} />;
  const nf = (n?: number) => new Intl.NumberFormat('ru-RU').format(n || 0);
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {[['Всего в играх', formatPlaytime(d.total_ms)], ['За неделю', formatPlaytime(d.week_ms)], ['Игр запущено', nf(d.games_played)], ['Достижений', nf(d.achievements)]].map(([l, v]) => (
        <div key={l} className="border border-[var(--line)] bg-black/20 px-3 py-2.5">
          <p className="tl-head text-[9px] font-bold uppercase tracking-[0.16em] tl-muted">{l}</p>
          <p className="tl-pixel mt-1 text-[15px] text-white">{v}</p>
        </div>
      ))}
    </div>
  );
}

function ProTop({ username }: { username?: string }) {
  const d = useProData(username);
  if (!d?.enabled || d.hidden || !d.top_games?.length) return <ProHidden data={d} />;
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      {d.top_games.slice(0, 3).map((g, i) => (
        <div key={g.game_id} className="tl-gcard">
          <div className="thumb"><img src={g.cover} alt={g.title} draggable={false} /></div>
          <div className="body">
            <h3 className="truncate">#{i + 1} {g.title}</h3>
            <p className="tl-term text-[14px] tl-muted">{formatPlaytime(g.playtime_ms)}</p>
          </div>
        </div>
      ))}
    </div>
  );
}

function ProRare({ username }: { username?: string }) {
  const d = useProData(username);
  if (!d?.enabled || d.hidden || !d.rare?.length) return <ProHidden data={d} />;
  return (
    <div className="flex flex-wrap gap-3">
      {d.rare.map((a, i) => (
        <div key={`${a.game_id}-${i}`} title={`${a.display_name} — ${a.title}${a.description ? `\n${a.description}` : ''}`} className="flex items-center gap-2 border border-[var(--line)] bg-black/20 py-1 pl-1 pr-3">
          {a.icon ? <img src={a.icon} alt="" className="h-10 w-10" loading="lazy" /> : <IconTrophy size={20} />}
          <span>
            <span className="tl-head block max-w-[180px] truncate text-[10px] font-bold text-white">{a.display_name}</span>
            <span className="tl-term block text-[13px] text-amber-300">{a.global_percent.toFixed(1)}% игроков</span>
          </span>
        </div>
      ))}
    </div>
  );
}

/** Типы витрин: заголовок, иконка с цветом и содержимое */
// wide — витрина на всю ширину сетки; узкие встают по две в ряд
const KINDS: Record<string, { title: string; Icon: ComponentType<{ size?: number; className?: string }>; tone: string; pro?: boolean; wide?: boolean; Body: ComponentType<{ item: Showcase; userId?: number; username?: string }> }> = {
  achievements: { title: 'Редкие достижения', Icon: IconAward, tone: 'text-accent', wide: true, Body: ({ userId }) => <BadgesShelf userId={userId} /> },
  text: {
    title: 'Информация',
    Icon: IconStar,
    tone: 'text-cyan',
    Body: ({ item }) => <p className="tl-term whitespace-pre-line text-[16px] italic leading-relaxed text-[#d9c4d3]">«{item.data || 'Никакой информации не указано...'}»</p>,
  },
  fav_game: { title: 'Любимая игра', Icon: IconDeviceGamepad, tone: 'text-violet', Body: ({ item }) => <FavoriteGame gameId={Number(item.data) || 0} /> },
  pro_stats: { title: 'Статистика игрока', Icon: IconChartBar, tone: 'text-amber-300', pro: true, wide: true, Body: ({ username }) => <ProStats username={username} /> },
  pro_top: { title: 'Топ игр по времени', Icon: IconDeviceGamepad, tone: 'text-amber-300', pro: true, wide: true, Body: ({ username }) => <ProTop username={username} /> },
  pro_rare: { title: 'Редчайшие достижения', Icon: IconTrophy, tone: 'text-amber-300', pro: true, Body: ({ username }) => <ProRare username={username} /> },
  pro_image: {
    title: 'Витрина',
    Icon: IconPhoto,
    tone: 'text-amber-300',
    pro: true,
    wide: true,
    Body: ({ item }) => (item.data ? <img src={item.data} alt="" loading="lazy" className="max-h-[420px] w-full border border-[var(--line)] object-contain bg-black/30" /> : <Hint>Картинка не загружена</Hint>),
  },
};

/** Витрины профиля (до трёх), выбранные пользователем в настройках. Неизвестные типы пропускаются. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- профиль приходит с сервера в свободной форме
export const ProfileShowcase = ({ profile, userId, username }: { profile: any; userId?: number; username?: string }) => {
  // Pro-витрины видны, только пока у владельца действует подписка
  const items = parseShowcases(profile).filter((s) => s.type in KINDS && (!KINDS[s.type].pro || profile?.is_pro));
  if (items.length === 0) return null;

  // сетка в два столбца: узкие витрины парами, широкие и оставшаяся без пары — на всю ширину
  const spans = items.map(() => false);
  for (let i = 0; i < items.length; i++) {
    if (KINDS[items[i].type].wide) { spans[i] = true; continue; }
    const next = items[i + 1];
    if (next && !KINDS[next.type].wide) { i++; continue; }
    spans[i] = true;
  }

  return (
    <div className="grid grid-cols-1 gap-[22px] text-left md:grid-cols-2">
      {items.map((item, i) => {
        const { title, Icon, tone, Body } = KINDS[item.type];
        return (
          <section key={`${item.type}-${i}`} className={`tl-panel min-w-0 p-[20px] ${spans[i] ? 'md:col-span-2' : ''}`}>
            <h3 className="tl-head mb-4 flex items-center gap-3 text-[11px] font-bold uppercase text-white" style={{ textShadow: 'var(--glow-sm)' }}>
              <Icon size={15} className={tone} /> {title}
              {KINDS[item.type].pro && <IconCrown size={13} className="ml-auto text-amber-300" />}
            </h3>
            <Body item={item} userId={userId} username={username || profile?.username} />
          </section>
        );
      })}
    </div>
  );
};
