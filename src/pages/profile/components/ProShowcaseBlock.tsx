import { useEffect, useState } from 'react';
import { IconCrown, IconFlame, IconTrophy } from '@tabler/icons-react';
import api from '../../../api';
import { formatPlaytime } from '../../../utils/playtime';

// Pro-витрина профиля (сервер: controllers/pro_showcase.go): время в играх, топ недели и за всё
// время, самые редкие достижения. Показывается только у подписчиков Pro и тем, кому видна
// библиотека игрока.

type Game = { game_id: number; title: string; cover: string; playtime_ms: number };
type Rare = { game_id: number; title: string; display_name: string; description: string; icon: string; global_percent: number; unlocked_at: string };
type Showcase = {
  enabled: boolean; hidden?: boolean;
  total_ms?: number; games_played?: number; week_ms?: number; achievements?: number;
  week_top?: Game[]; top_games?: Game[]; rare?: Rare[];
};

const GOLD = '#fbbf24';
const nf = (n: number) => new Intl.NumberFormat('ru-RU').format(n);

export default function ProShowcaseBlock({ username, onGameClick }: { username: string; onGameClick: (id: number) => void }) {
  const [data, setData] = useState<Showcase | null>(null);

  useEffect(() => {
    let alive = true;
    api.get<Showcase>(`/pro-showcase/${encodeURIComponent(username)}`)
      .then((r) => { if (alive) setData(r.data); })
      .catch(() => { if (alive) setData(null); });
    return () => { alive = false; };
  }, [username]);

  if (!data?.enabled || data.hidden) return null;
  const week = data.week_top || [];
  const top = data.top_games || [];
  const rare = data.rare || [];
  if (!data.total_ms && !rare.length) return null;

  return (
    <section
      className="tl-panel relative overflow-hidden p-[22px]"
      // золотой отсвет поверх обычного непрозрачного фона панели (раньше он заменял фон, и панель просвечивала)
      style={{ borderColor: 'rgba(251,191,36,.45)', background: 'linear-gradient(135deg, rgba(251,191,36,.12), transparent 55%), linear-gradient(180deg, var(--panel), var(--panel2))' }}
    >
      <h3 className="tl-head mb-4 flex items-center gap-2 text-[11px] font-bold text-white" style={{ textShadow: 'var(--glow-sm)' }}>
        <IconCrown size={14} style={{ color: GOLD }} /> PRO-ВИТРИНА
      </h3>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Всего в играх" value={formatPlaytime(data.total_ms)} />
        <Stat label="За неделю" value={formatPlaytime(data.week_ms)} />
        <Stat label="Игр запущено" value={nf(data.games_played || 0)} />
        <Stat label="Достижений" value={nf(data.achievements || 0)} />
      </div>

      {week.length > 0 && (
        <>
          <p className="tl-head mt-5 mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.16em] tl-muted">
            <IconFlame size={12} className="text-orange-400" /> Топ недели
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {week.map((g, i) => (
              <button key={g.game_id} type="button" onClick={() => onGameClick(g.game_id)} className="group relative overflow-hidden border border-[var(--line)] text-left hover:border-[var(--line-2)]">
                <img src={g.cover} alt="" loading="lazy" className="aspect-[460/215] w-full object-cover opacity-80 transition-opacity group-hover:opacity-100" />
                <span className="absolute left-2 top-2 tl-chip" style={{ color: GOLD, borderColor: 'rgba(251,191,36,.6)', background: 'rgba(0,0,0,.55)' }}>#{i + 1}</span>
                <div className="px-2.5 py-2">
                  <p className="tl-head truncate text-[11px] font-bold text-white">{g.title}</p>
                  <p className="tl-term text-[13px] tl-muted">{formatPlaytime(g.playtime_ms)} за неделю</p>
                </div>
              </button>
            ))}
          </div>
        </>
      )}

      {top.length > 0 && (
        <>
          <p className="tl-head mt-5 mb-2 text-[10px] font-bold uppercase tracking-[0.16em] tl-muted">Больше всего времени</p>
          <ul className="space-y-1.5">
            {top.map((g) => {
              const share = data.total_ms ? Math.max(4, Math.round((g.playtime_ms / data.total_ms) * 100)) : 0;
              return (
                <li key={g.game_id}>
                  <button type="button" onClick={() => onGameClick(g.game_id)} className="flex w-full items-center gap-3 text-left">
                    <span className="tl-term min-w-0 flex-1 truncate text-[14px] text-pearl/85 hover:text-white">{g.title}</span>
                    <span className="relative h-1.5 w-24 shrink-0 bg-white/5">
                      <span className="absolute inset-y-0 left-0" style={{ width: `${share}%`, background: `linear-gradient(90deg, ${GOLD}, rgb(var(--accent-rgb)))` }} />
                    </span>
                    <span className="tl-num w-16 shrink-0 text-right text-[13px] text-white">{formatPlaytime(g.playtime_ms)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {rare.length > 0 && (
        <>
          <p className="tl-head mt-5 mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.16em] tl-muted">
            <IconTrophy size={12} style={{ color: GOLD }} /> Самые редкие достижения
          </p>
          <div className="flex flex-wrap gap-2">
            {rare.map((a, i) => (
              <button
                key={`${a.game_id}-${i}`}
                type="button"
                onClick={() => onGameClick(a.game_id)}
                title={`${a.display_name} — ${a.title}${a.description ? `\n${a.description}` : ''}`}
                className="flex items-center gap-2 border border-[var(--line)] bg-black/20 py-1 pl-1 pr-2.5 hover:border-[var(--line-2)]"
              >
                {a.icon ? <img src={a.icon} alt="" className="h-8 w-8" loading="lazy" /> : <IconTrophy size={18} />}
                <span className="min-w-0 text-left">
                  <span className="tl-head block max-w-[160px] truncate text-[10px] font-bold text-white">{a.display_name}</span>
                  <span className="tl-term block text-[12px]" style={{ color: GOLD }}>{a.global_percent.toFixed(1)}% игроков</span>
                </span>
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="border border-[var(--line)] bg-black/20 px-3 py-2.5">
      <p className="tl-head text-[9px] font-bold uppercase tracking-[0.16em] tl-muted">{label}</p>
      <p className="tl-pixel mt-1 text-[15px] text-white">{value}</p>
    </div>
  );
}
