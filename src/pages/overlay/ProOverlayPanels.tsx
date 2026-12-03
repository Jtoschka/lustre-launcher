import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import {
  ArrowLeft, BookOpen, Camera, Cpu, Crown, FolderOpen, Gamepad2, Globe, Hourglass, Image as ImageIcon,
  MemoryStick, MonitorSmartphone, Pause, Play, RotateCcw, Search, Send, Thermometer, Timer, Trophy, X, PlayCircle,
} from 'lucide-react';
import { getGameAchievements, type GameAchievements } from '../../api/achievements';
import { formatDuration, type OverlayGame } from './overlayState';

// Pro-оверлей: правая колонка с вкладками (игра, система, гайды, достижения, таймер, скриншоты).
// Обычный оверлей без Pro остаётся прежним (OverlayPage). Данные системы и окно гайдов —
// в main-процессе (electron/overlay.cjs, electron/sysMonitor.cjs).

const electron = () => (window as any).electron;

export type SysSample = {
  cpu: number; cpuName: string; ramUsedMb: number; ramTotalMb: number;
  gpu: { name: string; load: number; temp: number; memUsedMb: number; memTotalMb: number } | null;
};

type Tab = 'game' | 'system' | 'guides' | 'achievements' | 'timer' | 'gallery';

const TABS: { id: Tab; title: string; icon: ReactNode }[] = [
  { id: 'game', title: 'Игра', icon: <Gamepad2 size={14} /> },
  { id: 'system', title: 'Система', icon: <Cpu size={14} /> },
  { id: 'guides', title: 'Гайды', icon: <BookOpen size={14} /> },
  { id: 'achievements', title: 'Достижения', icon: <Trophy size={14} /> },
  { id: 'timer', title: 'Таймер', icon: <Timer size={14} /> },
  { id: 'gallery', title: 'Скриншоты', icon: <ImageIcon size={14} /> },
];

/**
 * Правая колонка Pro-оверлея. gamePanel — обычные панели «Игра» и «Заметки»;
 * centerRef — область, поверх которой открывается окно гайдов; onSendToChat — скриншот в открытый чат.
 */
export function ProRightColumn({ game, gamePanel, centerRef, onSendToChat, hud, onToggleHud }: {
  game: OverlayGame | null;
  gamePanel: ReactNode;
  centerRef: RefObject<HTMLElement | null>;
  onSendToChat: (file: File) => void;
  hud: boolean;
  onToggleHud: (on: boolean) => void;
}) {
  const [tab, setTab] = useState<Tab>('game');
  return (
    <div className="min-h-0 flex flex-col gap-3">
      <div className="shrink-0 flex flex-wrap gap-1 border border-white/10 bg-black/40 p-1">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 text-[13px] transition-colors ${tab === t.id ? 'bg-[rgb(var(--accent-rgb)/.22)] text-white' : 'text-pearl/70 hover:text-white'}`}
          >
            {t.icon} {t.title}
          </button>
        ))}
        <span className="ml-auto flex items-center gap-1 px-2 text-[12px] text-amber-300" title="Lustre Pro"><Crown size={12} /> Pro</span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto custom-scrollbar">
        {tab === 'game' && <div className="flex flex-col gap-4">{gamePanel}</div>}
        {tab === 'system' && <SystemPanel hud={hud} onToggleHud={onToggleHud} />}
        {tab === 'guides' && <GuidesPanel game={game} centerRef={centerRef} />}
        {tab === 'achievements' && <AchievementsPanel game={game} />}
        {tab === 'timer' && <TimerPanel game={game} />}
        {tab === 'gallery' && <GalleryPanel onSendToChat={onSendToChat} />}
      </div>
    </div>
  );
}

function Box({ title, icon, children, aside }: { title: string; icon?: ReactNode; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="border border-white/10 bg-[#0b0512]/90">
      <header className="flex items-center gap-2 border-b border-white/10 px-4 py-2.5">
        {icon}
        <span className="tl-head text-[11px] font-bold uppercase tracking-[0.14em] text-white">{title}</span>
        <span className="ml-auto">{aside}</span>
      </header>
      <div className="p-4">{children}</div>
    </section>
  );
}

// ---------- Система ----------

function Meter({ label, value, sub, pct, icon }: { label: string; value: string; sub?: string; pct: number; icon: ReactNode }) {
  const color = pct >= 90 ? '#f87171' : pct >= 70 ? '#fbbf24' : 'rgb(var(--accent-rgb))';
  return (
    <div>
      <div className="flex items-center gap-2 text-[13px] text-pearl/80">
        {icon} <span>{label}</span>
        <span className="tl-num ml-auto text-[15px] text-white">{value}</span>
      </div>
      <div className="mt-1.5 h-1.5 bg-white/10">
        <div className="h-full transition-[width] duration-500" style={{ width: `${Math.min(100, Math.max(0, pct))}%`, background: color }} />
      </div>
      {sub && <p className="mt-1 truncate text-[12px] text-pearl/55" title={sub}>{sub}</p>}
    </div>
  );
}

function useSysSamples(intervalMs = 2000): SysSample | null {
  const [s, setS] = useState<SysSample | null>(null);
  useEffect(() => {
    let alive = true;
    const tick = () => electron()?.overlaySysStats?.().then((v: SysSample) => { if (alive) setS(v); }).catch(() => {});
    tick();
    const t = window.setInterval(tick, intervalMs);
    return () => { alive = false; window.clearInterval(t); };
  }, [intervalMs]);
  return s;
}

const gb = (mb: number) => `${(mb / 1024).toFixed(1)} ГБ`;

function SystemPanel({ hud, onToggleHud }: { hud: boolean; onToggleHud: (on: boolean) => void }) {
  const s = useSysSamples();
  return (
    <Box title="Монитор системы" icon={<MonitorSmartphone size={15} className="text-[var(--pink)]" />}>
      {!s ? <p className="text-[13px] text-pearl/60">Собираем данные…</p> : (
        <div className="flex flex-col gap-4">
          <Meter label="Процессор" value={`${s.cpu}%`} pct={s.cpu} sub={s.cpuName} icon={<Cpu size={14} />} />
          <Meter label="Память" value={`${gb(s.ramUsedMb)} / ${gb(s.ramTotalMb)}`} pct={(s.ramUsedMb / s.ramTotalMb) * 100} icon={<MemoryStick size={14} />} />
          {s.gpu ? (
            <>
              <Meter label="Видеокарта" value={`${s.gpu.load}%`} pct={s.gpu.load} sub={s.gpu.name} icon={<MonitorSmartphone size={14} />} />
              <Meter label="Видеопамять" value={`${gb(s.gpu.memUsedMb)} / ${gb(s.gpu.memTotalMb)}`} pct={(s.gpu.memUsedMb / Math.max(1, s.gpu.memTotalMb)) * 100} icon={<MemoryStick size={14} />} />
              <Meter label="Температура GPU" value={`${s.gpu.temp}°C`} pct={(s.gpu.temp / 95) * 100} icon={<Thermometer size={14} />} />
            </>
          ) : (
            <p className="text-[12px] leading-relaxed text-pearl/55">
              Загрузка и температура видеокарты доступны для NVIDIA (через драйвер). Для AMD и Intel без сторонних утилит их не получить.
            </p>
          )}
        </div>
      )}
      <label className="mt-4 flex cursor-pointer items-center gap-2 border-t border-white/10 pt-3 text-[13px] text-pearl/85">
        <input type="checkbox" checked={hud} onChange={(e) => onToggleHud(e.target.checked)} />
        Показывать счётчик в углу во время игры
      </label>
      <p className="mt-1 text-[12px] text-pearl/50">FPS самой игры лаунчер не видит — для этого нужен перехват рендера.</p>
    </Box>
  );
}

// ---------- Гайды ----------

type GuideState = { open: boolean; url: string; canBack: boolean };

function GuidesPanel({ game, centerRef }: { game: OverlayGame | null; centerRef: RefObject<HTMLElement | null> }) {
  const [q, setQ] = useState('');
  const [st, setSt] = useState<GuideState>({ open: false, url: '', canBack: false });
  const name = game?.name || '';

  useEffect(() => electron()?.onOverlayGuideState?.((s: GuideState) => setSt(s)), []);

  const rect = useCallback(() => {
    const r = centerRef.current?.getBoundingClientRect();
    return r ? { x: r.left, y: r.top, width: r.width, height: r.height } : undefined;
  }, [centerRef]);

  // окно гайда следует за областью при изменении размера оверлея
  useEffect(() => {
    if (!st.open) return;
    const onResize = () => electron()?.overlayGuideBounds?.(rect());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [st.open, rect]);

  const open = (url: string) => { void electron()?.overlayGuideOpen?.(url, rect()); };
  const search = (engine: 'google' | 'youtube' | 'fandom', text: string) => {
    const query = text.trim() || name;
    if (!query) return;
    const enc = encodeURIComponent(query);
    if (engine === 'youtube') open(`https://www.youtube.com/results?search_query=${enc}`);
    else if (engine === 'fandom') open(`https://www.google.com/search?q=${encodeURIComponent(`${query} wiki fandom`)}`);
    else open(`https://www.google.com/search?q=${enc}`);
  };
  const submit = () => {
    const v = q.trim();
    if (/^https?:\/\//i.test(v)) open(v);
    else search('google', v ? `${name} ${v}`.trim() : `${name} гайд`);
  };

  return (
    <Box title="Гайды и прохождения" icon={<BookOpen size={15} className="text-[var(--pink)]" />}>
      <p className="mb-3 text-[13px] leading-relaxed text-pearl/70">
        Страница откроется поверх чата — смотрите прохождение, не выходя из игры. Закрыть её можно здесь или вместе с оверлеем.
      </p>
      <div className="flex gap-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') submit(); }}
          placeholder={name ? `${name}: как пройти босса…` : 'Поиск или ссылка'}
          className="tl-field min-w-0 flex-1"
        />
        <button type="button" onClick={submit} className="tl-btn"><Search size={14} /></button>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={() => search('google', `${name} гайд`)} className="tl-btn ghost"><Globe size={14} /> Гайды</button>
        <button type="button" onClick={() => search('youtube', `${name} прохождение`)} className="tl-btn ghost"><PlayCircle size={14} /> Прохождение</button>
        <button type="button" onClick={() => search('fandom', name)} className="tl-btn ghost"><BookOpen size={14} /> Вики</button>
      </div>
      {st.open && (
        <div className="mt-4 flex items-center gap-2 border-t border-white/10 pt-3">
          <button type="button" disabled={!st.canBack} onClick={() => electron()?.overlayGuideBack?.()} className="tl-btn ghost disabled:opacity-40"><ArrowLeft size={14} /></button>
          <span className="min-w-0 flex-1 truncate text-[12px] text-pearl/60" title={st.url}>{st.url}</span>
          <button type="button" onClick={() => electron()?.overlayGuideClose?.()} className="tl-btn ghost"><X size={14} /> Закрыть</button>
        </div>
      )}
    </Box>
  );
}

// ---------- Достижения ----------

function AchievementsPanel({ game }: { game: OverlayGame | null }) {
  const [data, setData] = useState<GameAchievements | null>(null);
  const [error, setError] = useState('');
  const cid = game?.catalogId || 0;
  useEffect(() => {
    if (!cid) return;
    let alive = true;
    getGameAchievements(cid).then((d) => { if (alive) setData(d); }).catch(() => { if (alive) setError('Не удалось загрузить достижения'); });
    return () => { alive = false; };
  }, [cid]);

  if (!cid) return <Box title="Достижения" icon={<Trophy size={15} className="text-amber-300" />}><p className="text-[13px] text-pearl/60">Игра не из каталога Lustre — достижений нет.</p></Box>;
  if (error) return <Box title="Достижения" icon={<Trophy size={15} className="text-amber-300" />}><p className="text-[13px] text-red-300">{error}</p></Box>;
  if (!data) return <Box title="Достижения" icon={<Trophy size={15} className="text-amber-300" />}><p className="text-[13px] text-pearl/60">Загружаем…</p></Box>;
  if (!data.total) return <Box title="Достижения" icon={<Trophy size={15} className="text-amber-300" />}><p className="text-[13px] text-pearl/60">У этой игры нет достижений Steam.</p></Box>;

  const list = [...data.achievements].sort((a, b) => Number(!!b.unlocked_at) - Number(!!a.unlocked_at) || a.global_percent - b.global_percent);
  const pct = Math.round((data.unlocked_count / data.total) * 100);
  return (
    <Box title="Достижения" icon={<Trophy size={15} className="text-amber-300" />} aside={<span className="tl-num text-[13px] text-white">{data.unlocked_count}/{data.total}</span>}>
      <div className="mb-3 h-1.5 bg-white/10"><div className="h-full bg-amber-300" style={{ width: `${pct}%` }} /></div>
      <ul className="flex flex-col gap-2">
        {list.map((a) => {
          const open = !!a.unlocked_at;
          const secret = a.hidden && !open;
          return (
            <li key={a.name} className={`flex items-center gap-3 ${open ? '' : 'opacity-60'}`}>
              <img src={open ? a.icon : (a.icon_gray || a.icon)} alt="" className="h-9 w-9 shrink-0 border border-white/10" loading="lazy" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] text-white">{secret ? 'Скрытое достижение' : a.display_name}</p>
                <p className="truncate text-[12px] text-pearl/55">{secret ? 'Откроется по ходу игры' : a.description || '—'}</p>
              </div>
              <span className="shrink-0 text-[11px] text-pearl/50">{a.global_percent ? `${a.global_percent.toFixed(1)}%` : ''}</span>
            </li>
          );
        })}
      </ul>
    </Box>
  );
}

// ---------- Таймер и секундомер ----------

function TimerPanel({ game }: { game: OverlayGame | null }) {
  // секундомер: накопленное время + момент последнего старта (живёт, пока открыт оверлей-процесс)
  const [swAcc, setSwAcc] = useState(0);
  const [swStart, setSwStart] = useState<number | null>(null);
  const [laps, setLaps] = useState<number[]>([]);
  // таймер: момент окончания
  const [mins, setMins] = useState(10);
  const [endAt, setEndAt] = useState<number | null>(null);
  const firedRef = useRef(false);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 250); return () => window.clearInterval(t); }, []);

  const sw = swAcc + (swStart ? now - swStart : 0);
  const left = endAt ? Math.max(0, endAt - now) : 0;
  useEffect(() => {
    if (endAt && left === 0 && !firedRef.current) {
      firedRef.current = true;
      electron()?.overlayTimerDone?.(`${mins} мин прошло${game?.name ? ` — ${game.name}` : ''}`);
      setEndAt(null);
    }
  }, [left, endAt, mins, game?.name]);

  return (
    <div className="flex flex-col gap-4">
      <Box title="Секундомер" icon={<Timer size={15} className="text-[var(--pink)]" />}>
        <p className="tl-num text-center text-[34px] text-white tabular-nums">{formatDuration(sw)}<span className="text-[18px] text-pearl/60">.{String(Math.floor((sw % 1000) / 100))}</span></p>
        <div className="mt-3 flex justify-center gap-2">
          {swStart
            ? <button type="button" onClick={() => { setSwAcc(sw); setSwStart(null); }} className="tl-btn"><Pause size={14} /> Пауза</button>
            : <button type="button" onClick={() => setSwStart(Date.now())} className="tl-btn solid"><Play size={14} /> Старт</button>}
          <button type="button" disabled={!swStart} onClick={() => setLaps((l) => [sw, ...l].slice(0, 20))} className="tl-btn ghost disabled:opacity-40">Круг</button>
          <button type="button" onClick={() => { setSwAcc(0); setSwStart(null); setLaps([]); }} className="tl-btn ghost"><RotateCcw size={14} /></button>
        </div>
        {laps.length > 0 && (
          <ol className="mt-3 max-h-32 overflow-y-auto custom-scrollbar text-[13px] text-pearl/75">
            {laps.map((l, i) => <li key={i} className="flex justify-between border-b border-white/5 py-0.5"><span>Круг {laps.length - i}</span><span className="tabular-nums">{formatDuration(l)}</span></li>)}
          </ol>
        )}
      </Box>
      <Box title="Таймер" icon={<Hourglass size={15} className="text-[var(--pink)]" />}>
        {endAt ? (
          <>
            <p className="tl-num text-center text-[34px] text-white tabular-nums">{formatDuration(left)}</p>
            <div className="mt-3 flex justify-center"><button type="button" onClick={() => setEndAt(null)} className="tl-btn ghost"><X size={14} /> Отменить</button></div>
          </>
        ) : (
          <>
            <div className="flex flex-wrap justify-center gap-2">
              {[5, 10, 15, 30, 60].map((m) => (
                <button key={m} type="button" onClick={() => setMins(m)} className={`tl-btn ${mins === m ? '' : 'ghost'}`}>{m} мин</button>
              ))}
            </div>
            <div className="mt-3 flex justify-center">
              <button type="button" onClick={() => { firedRef.current = false; setEndAt(Date.now() + mins * 60_000); }} className="tl-btn solid"><Play size={14} /> Запустить</button>
            </div>
            <p className="mt-2 text-center text-[12px] text-pearl/55">Когда время выйдет, в игре появится уведомление.</p>
          </>
        )}
      </Box>
    </div>
  );
}

// ---------- Скриншоты ----------

type Shot = { name?: string; file: string; at?: number; thumb: string };

function GalleryPanel({ onSendToChat }: { onSendToChat: (file: File) => void }) {
  const [shots, setShots] = useState<Shot[]>([]);
  const [busy, setBusy] = useState('');
  const load = useCallback(() => { electron()?.overlayListAllScreenshots?.().then((l: Shot[]) => setShots(l || [])).catch(() => {}); }, []);
  useEffect(() => { load(); return electron()?.onOverlayOpen?.(load); }, [load]);

  const send = async (s: Shot) => {
    setBusy(s.file);
    try {
      const res = await electron()?.overlayReadScreenshot?.(s.file);
      if (!res?.data) return;
      onSendToChat(new File([res.data], res.name || 'screenshot.png', { type: 'image/png' }));
    } finally {
      setBusy('');
    }
  };

  return (
    <Box
      title="Скриншоты сессии"
      icon={<Camera size={15} className="text-[var(--pink)]" />}
      aside={<button type="button" onClick={() => electron()?.overlayOpenScreenshotsFolder?.()} className="flex items-center gap-1 text-[12px] text-pearl/70 hover:text-white"><FolderOpen size={13} /> Папка</button>}
    >
      {!shots.length ? <p className="text-[13px] text-pearl/60">Скриншотов этой игры пока нет.</p> : (
        <>
          <p className="mb-2 text-[12px] text-pearl/55">Откройте диалог с другом в чате слева и нажмите «В чат» под снимком.</p>
          <div className="grid grid-cols-2 gap-2">
            {shots.map((s) => (
              <figure key={s.file} className="border border-white/10 bg-black">
                <button type="button" onClick={() => electron()?.overlayOpenScreenshot?.(s.file)} className="block w-full" title="Открыть">
                  {s.thumb && <img src={s.thumb} alt="" className="aspect-video w-full object-cover" draggable={false} />}
                </button>
                <figcaption className="flex items-center justify-between gap-1 px-2 py-1 text-[11px] text-pearl/60">
                  <span className="truncate">{s.at ? new Date(s.at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) : ''}</span>
                  <button type="button" disabled={!!busy} onClick={() => void send(s)} className="flex items-center gap-1 text-pearl/80 hover:text-[var(--pink)] disabled:opacity-40">
                    <Send size={12} /> В чат
                  </button>
                </figcaption>
              </figure>
            ))}
          </div>
        </>
      )}
    </Box>
  );
}
