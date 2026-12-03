import type { ReactNode } from 'react';
import { IconActivity, IconDna2, IconFlame, IconHeart, IconTrophy } from '@tabler/icons-react';
import type { ProfileSummary, SummaryGame } from '../../../api/profileSummary';
import { formatPlaytime } from '../../../utils/playtime';

// Блоки обзора профиля из сводки (api/profileSummary.ts): любимая игра, недавние игры,
// карта активности по дням и «ДНК игрока» по жанрам.

const HEAD = 'tl-head text-[11px] font-bold uppercase tracking-[.2em]';

export function DossierPanel({ title, icon, color, aside, children, className = '' }: {
  title: string; icon: ReactNode; color: string; aside?: ReactNode; children: ReactNode; className?: string;
}) {
  return (
    <section className={`tl-panel p-[20px] ${className}`}>
      <div className="mb-3.5 flex items-baseline gap-3">
        <h3 className={`${HEAD} flex items-center gap-2`} style={{ color }}>{icon} {title}</h3>
        {aside && <span className="tl-term ml-auto text-[16px] tl-muted">{aside}</span>}
      </div>
      {children}
    </section>
  );
}

/** Любимая игра: крупная карточка с обложкой во всю ширину */
export function FavoriteGameCard({ game, onOpen }: { game: SummaryGame; onOpen: (id: number) => void }) {
  const pct = game.achievements_total ? Math.round(((game.achievements_unlocked || 0) * 100) / game.achievements_total) : 0;
  return (
    <button
      type="button"
      onClick={() => onOpen(game.game_id)}
      className="group relative block min-h-[230px] w-full overflow-hidden border border-[var(--line-2)] text-left"
      style={{ clipPath: 'polygon(0 14px, 14px 0, 100% 0, 100% calc(100% - 14px), calc(100% - 14px) 100%, 0 100%)' }}
    >
      {game.cover && <img src={game.cover} alt="" className="absolute inset-0 h-full w-full object-cover opacity-70 transition-transform duration-700 group-hover:scale-105" />}
      <div aria-hidden className="absolute inset-0" style={{ background: 'linear-gradient(to top, #060309 12%, rgba(6,3,9,.35) 70%, transparent)' }} />
      <div className="relative flex min-h-[230px] flex-col justify-between p-5">
        <p className={`${HEAD} flex items-center gap-2 text-[var(--pink)]`}><IconHeart size={13} /> {game.favorite ? 'Любимая игра' : 'Больше всего часов'}</p>
        <div>
          <h3 className="tl-pixel text-[28px] leading-tight text-white md:text-[34px]">{game.title}</h3>
          <div className="tl-term mt-2 flex flex-wrap gap-x-5 text-[18px] text-pearl/85">
            <span>{formatPlaytime(game.playtime_ms)}</span>
            {!!game.achievements_total && <span>{game.achievements_unlocked} / {game.achievements_total} достижений</span>}
          </div>
          {!!game.achievements_total && (
            <div className="mt-2 h-1.5 bg-white/10"><div className="h-full" style={{ width: `${pct}%`, background: 'linear-gradient(90deg, #fbbf24, rgb(var(--accent-rgb)))' }} /></div>
          )}
        </div>
      </div>
    </button>
  );
}

/** Недавние игры (для всех; у Pro рядом ещё и топ недели в Pro-витрине) */
export function RecentGames({ games, onOpen }: { games: SummaryGame[]; onOpen: (id: number) => void }) {
  return (
    <DossierPanel title="Недавно играл" icon={<IconFlame size={13} />} color="#fb923c" className="h-full">
      {!games.length ? (
        <p className="tl-term text-[16px] tl-muted">Пока не запускал игры из Lustre.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {games.map((g) => (
            <button key={g.game_id} type="button" onClick={() => onOpen(g.game_id)} className="flex items-center gap-3 text-left">
              {g.cover ? <img src={g.cover} alt="" className="aspect-[460/215] w-[72px] shrink-0 object-cover" /> : <span className="h-[34px] w-[72px] shrink-0 bg-white/5" />}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-bold text-white hover:text-accent">{g.title}</span>
                <span className="tl-term block text-[15px] tl-muted">{formatPlaytime(g.playtime_ms)}{g.last_played_at ? ` · ${ago(g.last_played_at)}` : ''}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </DossierPanel>
  );
}

const RANK_COLORS = ['#fbbf24', '#e5e7eb', '#fb923c'];

/** Топ недели (как в макете): ранг, обложка, полоса времени относительно лидера, часы */
export function WeekTop({ games, onOpen }: { games: SummaryGame[]; onOpen: (id: number) => void }) {
  const max = Math.max(1, ...games.map((g) => g.playtime_ms));
  const total = games.reduce((n, g) => n + g.playtime_ms, 0);
  return (
    <DossierPanel title="Топ недели" icon={<IconTrophy size={13} />} color="#fb923c" aside={formatPlaytime(total)} className="h-full">
      <div className="flex flex-col gap-3.5">
        {games.map((g, i) => (
          <button key={g.game_id} type="button" onClick={() => onOpen(g.game_id)} className="group flex items-center gap-2.5 text-left">
            <span className="tl-pixel w-8 shrink-0 text-[20px]" style={{ color: RANK_COLORS[i] || 'var(--muted)', textShadow: i === 0 ? '0 0 8px rgba(251,191,36,.6)' : undefined }}>#{i + 1}</span>
            {g.cover ? <img src={g.cover} alt="" className="aspect-[460/215] w-[64px] shrink-0 object-cover" /> : <span className="h-[30px] w-[64px] shrink-0 bg-white/5" />}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-bold text-white group-hover:text-accent">{g.title}</span>
              <span className="mt-1.5 block h-1 bg-white/10">
                <span className="block h-full" style={{ width: `${Math.max(6, Math.round((g.playtime_ms * 100) / max))}%`, background: 'rgb(var(--accent-rgb))' }} />
              </span>
            </span>
            <span className="tl-term shrink-0 text-[16px] text-white">{formatPlaytime(g.playtime_ms)}</span>
          </button>
        ))}
      </div>
    </DossierPanel>
  );
}

function ago(iso: string): string {
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  if (d <= 0) return 'сегодня';
  if (d === 1) return 'вчера';
  if (d < 7) return `${d} дн. назад`;
  return new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
}

/** Карта активности: 16 недель по дням, яркость — сколько играл в этот день */
export function ActivityHeatmap({ heatmap }: { heatmap: NonNullable<ProfileSummary['heatmap']> }) {
  const weeks: number[][] = [];
  for (let i = 0; i < heatmap.days.length; i += 7) weeks.push(heatmap.days.slice(i, i + 7));
  const start = new Date(`${heatmap.start}T00:00:00Z`);
  const level = (ms: number) => (ms < 0 ? -1 : ms === 0 ? 0 : ms < 1800_000 ? 1 : ms < 7200_000 ? 2 : 3);
  const bg = ['rgba(255,255,255,.08)', 'rgb(var(--accent-rgb)/.32)', 'rgb(var(--accent-rgb)/.62)', 'rgb(var(--accent-rgb))'];
  const aside = heatmap.best_ms > 0
    ? `${heatmap.streak > 1 ? `серия ${heatmap.streak} дн. · ` : ''}лучший день ${formatPlaytime(heatmap.best_ms)}`
    : 'данные копятся с этой версии';
  return (
    <DossierPanel title="Активность · 16 недель" icon={<IconActivity size={13} />} color="#22d3ee" aside={aside}>
      <div className="grid gap-[4px]" style={{ gridTemplateColumns: `repeat(${weeks.length}, minmax(0, 1fr))` }}>
        {weeks.map((w, wi) => (
          <div key={wi} className="grid gap-[4px]" style={{ gridTemplateRows: 'repeat(7, 1fr)' }}>
            {w.map((ms, di) => {
              const lv = level(ms);
              const date = new Date(start.getTime() + (wi * 7 + di) * 86400000);
              return (
                <span
                  key={di}
                  title={lv < 0 ? '' : `${date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}: ${ms ? formatPlaytime(ms) : 'не играл'}`}
                  className="h-[15px]"
                  style={{ background: lv < 0 ? 'transparent' : bg[lv], boxShadow: lv === 3 ? 'var(--glow-sm)' : undefined }}
                />
              );
            })}
          </div>
        ))}
      </div>
      <div className="tl-term mt-2.5 flex items-center gap-1.5 text-[14px] text-[var(--muted-2)]">
        <span>меньше</span>
        {bg.map((c) => <span key={c} className="h-[11px] w-[11px]" style={{ background: c }} />)}
        <span>больше</span>
      </div>
    </DossierPanel>
  );
}

const DNA_COLORS = ['rgb(var(--accent-rgb))', '#a855f7', '#22d3ee', '#f97316', '#34d399'];

/** «ДНК игрока»: доли жанров по наигранному времени, полосы из сегментов */
export function PlayerDNA({ dna }: { dna: NonNullable<ProfileSummary['dna']> }) {
  return (
    <DossierPanel title="ДНК игрока" icon={<IconDna2 size={13} />} color="#a855f7">
      <div className="flex flex-col gap-3">
        {dna.map((g, i) => {
          const filled = Math.max(1, Math.round(g.pct / 5));
          return (
            <div key={g.name}>
              <div className="tl-term flex justify-between text-[17px]"><span className="truncate">{g.name}</span><span className="tl-muted">{g.pct}%</span></div>
              <div className="mt-1 grid gap-[2px]" style={{ gridTemplateColumns: 'repeat(20, minmax(0, 1fr))' }}>
                {Array.from({ length: 20 }, (_, k) => (
                  <span key={k} className="h-[9px] -skew-x-[20deg]" style={{ background: k < filled ? DNA_COLORS[i % DNA_COLORS.length] : 'rgba(255,255,255,.07)' }} />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </DossierPanel>
  );
}
