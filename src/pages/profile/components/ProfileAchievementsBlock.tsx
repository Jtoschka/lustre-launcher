import { useEffect, useState } from 'react';
import { Trophy } from 'lucide-react';
import { getUserAchievements, type UserAchievementsSummary } from '../../../api/achievements';

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('ru-RU', { day: '2-digit', month: 'short', year: 'numeric' });
const GOLD = '#fbbf24';
const HEX = 'polygon(50% 0, 100% 25%, 100% 75%, 50% 100%, 0 75%, 0 25%)';

type Ach = UserAchievementsSummary['recent'][number];

/**
 * Достижения игрока в профиле (как в макете «досье»): сетка в два столбца из самых редких
 * достижений — шестиугольная иконка, игра и полоса редкости; ниже прогресс по играм, тоже сеткой.
 */
export default function ProfileAchievementsBlock({ userId, onGameClick }: { userId: number; onGameClick: (gameId: number) => void }) {
  const [data, setData] = useState<UserAchievementsSummary | null>(null);

  useEffect(() => {
    let alive = true;
    setData(null);
    if (!(Number(userId) > 0)) return;
    getUserAchievements(userId).then((d) => alive && setData(d), () => alive && setData(null));
    return () => { alive = false; };
  }, [userId]);

  if (!data || !data.total) return null;
  // старый сервер без rarest — берём последние открытые, самые редкие сверху
  const rarest: Ach[] = Array.isArray(data.rarest) && data.rarest.length
    ? data.rarest
    : [...(Array.isArray(data.recent) ? data.recent : [])].filter((a) => a.global_percent > 0).sort((a, b) => a.global_percent - b.global_percent).slice(0, 6);
  const games = Array.isArray(data.games) ? data.games : [];

  return (
    <section
      className="tl-panel p-[20px]"
      style={{ borderColor: 'rgba(251,191,36,.45)', background: 'linear-gradient(135deg, rgba(251,191,36,.08), transparent 50%), linear-gradient(180deg, var(--panel), var(--panel2))' }}
    >
      <div className="mb-3.5 flex items-baseline gap-3">
        <h3 className="tl-head flex items-center gap-2 text-[11px] font-bold uppercase tracking-[.2em]" style={{ color: GOLD }}>
          <Trophy size={13} /> {rarest.length ? 'Редчайшие достижения' : 'Достижения'}
        </h3>
        <span className="tl-term ml-auto text-[16px] tl-muted">всего {data.total}</span>
      </div>

      {rarest.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {rarest.map((a) => {
            const bar = Math.max(3, Math.min(100, Math.round(a.global_percent * 4)));
            return (
              <button
                key={`${a.game_id}-${a.name}`}
                type="button"
                onClick={() => a.game_id && onGameClick(a.game_id)}
                title={`${a.display_name || a.name}${a.description ? ` — ${a.description}` : ''}\n${a.title || ''} · ${fmtDate(a.unlocked_at)}`}
                className="flex items-center gap-3 border border-amber-400/25 bg-black/25 p-2.5 text-left transition-colors hover:border-amber-400/60"
              >
                <span className="relative h-12 w-12 shrink-0" style={{ clipPath: HEX, background: 'linear-gradient(135deg, #fbbf24, #f97316)' }}>
                  {a.icon && <img src={a.icon} alt="" loading="lazy" className="absolute inset-[2px] h-[calc(100%-4px)] w-[calc(100%-4px)] object-cover" style={{ clipPath: HEX }} />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-bold text-white">{a.display_name || a.name}</span>
                  <span className="tl-term block truncate text-[15px] tl-muted">{a.title || 'Игра'}</span>
                  <span className="mt-1 flex items-center gap-2">
                    <span className="h-1 flex-1 bg-white/10"><span className="block h-full" style={{ width: `${bar}%`, background: GOLD }} /></span>
                    <span className="tl-term text-[15px]" style={{ color: '#fcd34d' }}>{a.global_percent.toFixed(1)}%</span>
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}

      {games.length > 0 && (
        <>
          <p className="tl-head mb-2.5 mt-5 text-[10px] font-bold uppercase tracking-[.18em] tl-muted">Прогресс по играм</p>
          <ul className="grid grid-cols-1 gap-x-5 gap-y-3 sm:grid-cols-2">
            {games.slice(0, 6).map((g) => {
              const pct = g.total > 0 ? Math.min(100, Math.round((g.unlocked / g.total) * 100)) : 0;
              return (
                <li key={g.app_id}>
                  <button type="button" onClick={() => g.game_id && onGameClick(g.game_id)} className="group flex w-full items-center gap-3 text-left">
                    {g.cover && <img src={g.cover} alt="" loading="lazy" className="aspect-[460/215] w-[68px] shrink-0 border border-white/10 object-cover" />}
                    <span className="min-w-0 flex-1">
                      <span className="tl-term block truncate text-[15px] text-pearl/85 group-hover:text-white">{g.title || `Игра ${g.app_id}`}</span>
                      <span className="mt-1 flex items-center gap-2">
                        <span className="relative h-1.5 flex-1 bg-black/40">
                          <span className="absolute inset-y-0 left-0" style={{ width: `${pct}%`, background: pct >= 100 ? GOLD : 'var(--pink)' }} />
                        </span>
                        <span className="tl-term text-[13px] text-[var(--muted)]">{g.unlocked}/{g.total || '?'}</span>
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {data.games_perfect > 0 && (
        <p className="tl-term mt-3 text-[14px] text-amber-300">Все достижения открыты в {data.games_perfect} {data.games_perfect === 1 ? 'игре' : 'играх'}</p>
      )}
    </section>
  );
}
