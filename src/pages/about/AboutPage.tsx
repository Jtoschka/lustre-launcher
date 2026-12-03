import { useEffect, useRef, useState, type ReactNode, type SyntheticEvent } from 'react';
import { Link } from 'react-router-dom';
import api from '../../api';
import { downloadAndroidUrl, downloadWindowsUrl } from '../../utils/downloads';
import { gameKeyArtUrl } from '../../utils/gameBanner';
import OfficialLinks, { DocLinks } from '../../components/OfficialLinks';
import './about.css';

/* ============================================================
   ABOUT — страница-витрина лаунчера.
   Только web-версия (роут регистрируется в App.tsx при isWeb).
   Данные игр берутся из публичного GET /games/ (без авторизации),
   при недоступности API — встроенный статический снимок.
   ============================================================ */

interface ApiGame {
  /** сервер отдаёт ID (gorm.Model); id — на всякий случай */
  ID?: number;
  id?: number;
  title: string;
  description?: string | null;
  release_date?: string | null;
  age_rating?: string | null;
  is_adult?: boolean;
  banner_url?: string | null;
  header_image?: string | null;
  features?: unknown;
  tags?: { name?: string }[] | null;
}

interface AboutSlide {
  id: number;
  adult: boolean;
  title: string;
  year: string;
  age: string;
  tags: string[];
  /** обложка Steam (capsule_616x353) или картинка игры не из Steam */
  cover: string;
  /** запасная картинка, если capsule у игры нет */
  thumb?: string;
  desc: string;
}

interface AboutCard {
  id: number;
  age: string;
  title: string;
  img: string;
  year?: string;
  genre?: string;
  adult?: boolean;
}

const S = 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/';

/* ---------- статический фолбэк (снимок каталога) ---------- */
const FALLBACK_SLIDES_CLEAN: AboutSlide[] = [
  { id: 249, adult: false, title: 'PAPERHEAD', year: '2026', age: '18+', tags: ['Синглплеер'], cover: S + '2680280/page_bg_raw.jpg?t=1791732488', desc: 'В волшебном картонном мире что-то пошло не так... Используй покрытый загадочными рунами карандаш, кучу разнообразного оружия и сокрушительный пинок, чтобы пробиться сквозь толпы ужасных исчадий картонного ада.' },
  { id: 136, adult: false, title: 'Valheim', year: '2026', age: '12+', tags: ['Синглплеер', 'Кооп'], cover: S + '892970/page_bg_raw.jpg?t=1790220314', desc: 'Симулятор выживания и исследования для компании от 1 до 10 человек. Вас ждёт процедурно генерируемый мир, пропитанный духом скандинавских мифов.' },
  { id: 135, adult: false, title: 'Breathedge 2', year: '2026', age: '18+', tags: ['Синглплеер'], cover: S + '2412960/e65036bad87fc4d381c8d66438d94d0ac245bbcb/page_bg_raw.jpg?t=1788324312', desc: 'Выживайте на краю космоса! Создавайте и улучшайте инструменты, добывайте ресурсы и защитите галактику, летящую в тартарары.' },
  { id: 180, adult: false, title: 'Graveyard Keeper 2', year: '2026', age: '16+', tags: ['Синглплеер'], cover: S + '4358690/header.jpg', desc: 'Самый недостоверный симулятор смотрителя на средневековом кладбище возвращается! Восстановите город, управляйте кладбищем, автоматизируйте производство и ведите свою армию нежити в бой.' },
];
const FALLBACK_SLIDES_ADULT: AboutSlide[] = [
  { id: 354, adult: true, title: 'Beauties of Blackfall', year: '2026', age: '18+', tags: ['Синглплеер'], cover: 'https://img.itch.zone/aW1nLzMwOTEzMzgxLnBuZw==/original/ji%2FM4m.png', desc: 'Эротический кулинарный боевой дек-билдер: собирайте колоду приёмов и блюд, сражайтесь и продвигайтесь сквозь тёмный городок Blackfall.' },
  { id: 381, adult: true, title: 'NPC Tales: The Adventurer Demo', year: '2026', age: '18+', tags: ['Синглплеер'], cover: 'https://img.itch.zone/aW1nLzMwOTE0NTU2LnBuZw==/original/PqmDRV.png', desc: 'Вторая демо-версия взрослого фэнтези-рпг NPC Tales: отряд приключенцев, таверна и приключения с лицензией на всё.' },
  { id: 290, adult: true, title: 'Toybox Descend', year: '2026', age: '18+', tags: ['Синглплеер'], cover: 'https://img.itch.zone/aW1nLzMwNzY3ODc0LnBuZw==/original/mf8k3w.png', desc: '3D-роглайк с ближним боем и взрослым контентом: спускайтесь в глубины испытаний, меняя снаряжение от забега к забегу.' },
  { id: 287, adult: true, title: 'Waterpark of Love', year: '2026', age: '18+', tags: ['Синглплеер'], cover: 'https://img.itch.zone/aW1nLzMwNjk2OTMyLnBuZw==/original/xLkriL.png', desc: 'Эротическое приключение от первого лица в аквапарке: солнце, вода и герои, которые точно не про водные горки.' },
];
const FALLBACK_GRID: AboutCard[] = [
  { id: 150, age: '12+', title: 'Hades II', img: S + '1145350/91ac334a2c137d08968ccc0bc474a02579602100/header.jpg?t=1779901265' },
  { id: 190, age: '12+', title: 'Palworld', img: S + '1623730/6912f19c43a95ff5fe514eedd35e68bf12335459/header.jpg?t=1790336367' },
  { id: 136, age: '12+', title: 'Valheim', img: S + '892970/1888731b59362fca6c026cdbafa3dfffd45c3146/header_alt_assets_6.jpg?t=1790220314' },
  { id: 120, age: '12+', title: 'Subnautica 2', img: S + '1962700/header.jpg?t=1785967256' },
  { id: 201, age: '16+', title: 'R.E.P.O.', img: S + '3241660/1ea445e044a2d5b09cfa8291350b63ebed6e5741/header.jpg?t=1778158882' },
  { id: 153, age: '18+', title: 'DOOM: The Dark Ages', img: S + '3017860/header.jpg?t=1789406231' },
  { id: 180, age: '16+', title: 'Graveyard Keeper 2', img: S + '4358690/7f50e84b1ea954a0edb7434eb8c02cd9b06909aa/header_alt_assets_1_russian.jpg?t=1790169326' },
  { id: 276, age: '12+', title: 'UNBEATABLE', img: S + '2240620/a3fe80f8848d0583be61f24292799e7f796e6319/header.jpg?t=1789392242' },
  { id: 257, age: '16+', title: 'Streamer Life Simulator 2', img: S + '2890830/header.jpg?t=1786957839' },
  { id: 244, age: '12+', title: 'The Talos Principle: Reawakened', img: S + '2806640/header.jpg?t=1778598180' },
  { id: 273, age: '12+', title: 'Yunyun Syndrome!? Rhythm Psychosis', img: S + '2914150/b58ce7618c376997fa067ab78906652f1d62d995/header.jpg?t=1791513577' },
  { id: 202, age: '7+', title: 'Rhythia', img: S + '2250500/7466f597a3eb3bad16b0180be3deef182d222690/header.jpg?t=1786627361' },
];
const FALLBACK_MARQUEE: AboutCard[] = FALLBACK_GRID.concat([
  { id: 249, age: '18+', title: 'PAPERHEAD', img: S + '2680280/0b30058f0a9d5ad4ed698367b19bad97001faa02/header.jpg?t=1791732488' },
  { id: 135, age: '18+', title: 'Breathedge 2', img: S + '2412960/083885c9265403cf35f96efa398d620ca06ec2ae/header.jpg?t=1788324312' },
  { id: 123, age: '18+', title: 'Shift At Midnight', img: S + '3722330/759ecea2ffe1ad3819aefdda79e265b8b332bf8f/header.jpg?t=1789401053' },
  { id: 277, age: '18+', title: 'DIVE or DIE', img: S + '3590290/e0279893a393cecd472e1475d16ddb648aad15a3/header.jpg?t=1785164308' },
  { id: 137, age: '18+', title: 'Mewgenics', img: S + '686060/aa8075d11165fef4d4d0d09c156f0da0623b5da1/header.jpg?t=1788661023' },
  { id: 154, age: '18+', title: 'Tiny Bunny', img: S + '1421250/962b6acf018040320b5a07df4f9e635a705664f0/header_russian.jpg?t=1789917370' },
  { id: 262, age: '12+', title: 'He is Coming', img: S + '2824490/02598f72d80e7c5da9f4b418f7fce15532d60388/header.jpg?t=1791278735' },
  { id: 269, age: '18+', title: 'Labyrinth Of The Demon King', img: S + '1804010/53398a473dbe1449743c585c48a722c2d0c23b83/header.jpg?t=1777590626' },
  { id: 250, age: '18+', title: 'CRUEL', img: S + '2689470/header.jpg?t=1778986231' },
  { id: 274, age: '16+', title: 'NEEDY STREAMER OVERLOAD', img: S + '3215170/header.jpg?t=1770251827' },
]);

/* ---------- помощники ---------- */
const stripHtml = (s?: string | null) =>
  String(s || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

const validYear = (d?: string | null) => {
  const y = Number(String(d || '').slice(0, 4));
  return y >= 2015 && y <= 2027;
};

const featureTags = (f: unknown): string[] => {
  let obj: any = f;
  if (typeof f === 'string') { try { obj = JSON.parse(f); } catch { obj = null; } }
  if (!obj || typeof obj !== 'object') return ['Синглплеер'];
  const out: string[] = [];
  if (obj.singlePlayer) out.push('Синглплеер');
  if (obj.coop) out.push('Кооп');
  if (obj.multiplayer) out.push('Мультиплеер');
  if (obj.online) out.push('Онлайн');
  return out.length ? out : ['Синглплеер'];
};

/** capsule_616x353 есть не у всех игр Steam — тогда берём header_image */
const artFallback = (g: AboutSlide) => (e: SyntheticEvent<HTMLImageElement>) => {
  const img = e.currentTarget;
  if (g.thumb && img.src !== g.thumb) img.src = g.thumb;
};

const toSlide = (g: ApiGame): AboutSlide => ({
  id: Number(g.ID ?? g.id) || 0,
  adult: !!g.is_adult,
  title: g.title,
  year: String(g.release_date || '').slice(0, 4),
  age: g.age_rating || '—',
  tags: featureTags(g.features),
  cover: gameKeyArtUrl(g),
  thumb: g.header_image || g.banner_url || '',
  desc: stripHtml(g.description).slice(0, 230) || 'Игра каталога Lustre — подробности на странице.',
});

const toCard = (g: ApiGame): AboutCard => ({
  id: Number(g.ID ?? g.id) || 0,
  age: g.age_rating || '—',
  title: g.title,
  img: g.header_image || g.banner_url || '',
  year: validYear(g.release_date) ? String(g.release_date).slice(0, 4) : '',
  genre: g.tags?.find((t) => t?.name)?.name || '',
  adult: !!g.is_adult,
});

/* ---------- живые данные (публичный API, без авторизации) ---------- */
interface AboutData {
  slides: AboutSlide[];
  rowNew: AboutCard[];
  rowAdded: AboutCard[];
  rowAdult: AboutCard[];
  total: number;
  adultCount: number;
}

const ROW_SIZE = 14;

async function loadLive(): Promise<AboutData> {
  const [cleanRes, adultRes, listRes, totalRes, adultCountRes] = await Promise.all([
    api.get('/games/', { params: { limit: 40, sort: 'date-new', adult: '0' } }),
    api.get('/games/', { params: { limit: 40, sort: 'date-new', adult: '1' } }),
    api.get('/games/', { params: { limit: 30, sort: 'added-new', adult: '0' } }),
    api.get('/games/', { params: { limit: 1 } }),
    api.get('/games/', { params: { limit: 1, adult: '1' } }),
  ]);
  const cleanGames = (cleanRes.data as ApiGame[]).filter(g => validYear(g.release_date));
  const adultGames = (adultRes.data as ApiGame[]).filter(g => validYear(g.release_date));
  // слайдер «Топ новинки»: три обычные игры и три 18+
  const clean = cleanGames.filter(g => g.banner_url || g.header_image).slice(0, 3).map(toSlide);
  const adult = adultGames.filter(g => g.banner_url || g.header_image).slice(0, 3).map(toSlide);
  const rowNew = cleanGames.map(toCard).filter(c => c.img).slice(0, ROW_SIZE);
  const seen = new Set(rowNew.map(c => c.id));
  const rowAdded = (listRes.data as ApiGame[]).map(toCard).filter(c => c.img && !seen.has(c.id)).slice(0, ROW_SIZE);
  const rowAdult = adultGames.map(toCard).filter(c => c.img).slice(0, ROW_SIZE);
  const total = Number(totalRes.headers['x-total-count']) || 0;
  const adultCount = Number(adultCountRes.headers['x-total-count']) || 0;
  if (!clean.length || !rowNew.length) throw new Error('empty');
  return { slides: [...clean, ...adult], rowNew, rowAdded, rowAdult, total, adultCount };
}

const FALLBACK_DATA: AboutData = {
  slides: [...FALLBACK_SLIDES_CLEAN.slice(0, 3), ...FALLBACK_SLIDES_ADULT.slice(0, 3)]
    .map((s) => ({ ...s, thumb: s.cover, cover: gameKeyArtUrl({ header_image: s.cover }) })),
  rowNew: FALLBACK_GRID,
  rowAdded: FALLBACK_MARQUEE.slice(FALLBACK_GRID.length),
  rowAdult: [],
  total: 262,
  adultCount: 128,
};

/* ---------- пиксельные иконки (SVG defs) ---------- */
const ICONS: Record<string, ReactNode> = {
  'i-spark': <><rect x="7" y="1" width="2" height="2" /><rect x="5" y="3" width="6" height="2" /><rect x="3" y="5" width="10" height="2" /><rect x="1" y="7" width="14" height="2" /><rect x="3" y="9" width="10" height="2" /><rect x="5" y="11" width="6" height="2" /><rect x="7" y="13" width="2" height="2" /></>,
  'i-monitor': <><rect x="2" y="2" width="12" height="2" /><rect x="2" y="2" width="2" height="9" /><rect x="12" y="2" width="2" height="9" /><rect x="2" y="9" width="12" height="2" /><rect x="7" y="11" width="2" height="2" /><rect x="5" y="13" width="6" height="1" /></>,
  'i-users': <><rect x="2" y="3" width="4" height="4" /><rect x="1" y="8" width="6" height="5" /><rect x="9" y="4" width="5" height="3" /><rect x="8" y="8" width="7" height="5" /></>,
  'i-cart': <><rect x="2" y="3" width="2" height="2" /><rect x="4" y="5" width="10" height="2" /><rect x="5" y="7" width="8" height="4" /><rect x="5" y="12" width="2" height="2" /><rect x="11" y="12" width="2" height="2" /></>,
  'i-box': <><rect x="2" y="4" width="12" height="10" /><rect x="2" y="7" width="12" height="2" fill="#0b0210" /><rect x="6" y="9" width="4" height="3" fill="#0b0210" /></>,
  'i-shield': <><rect x="3" y="2" width="10" height="2" /><rect x="2" y="4" width="12" height="7" /><rect x="4" y="11" width="8" height="3" /><rect x="7" y="5" width="2" height="5" fill="#0b0210" /></>,
  'i-phone': <><rect x="4" y="1" width="8" height="14" /><rect x="5" y="3" width="6" height="9" fill="#0b0210" /><rect x="7" y="13" width="2" height="1" /></>,
  'i-download': <><rect x="7" y="2" width="2" height="7" /><rect x="5" y="7" width="6" height="2" /><rect x="3" y="9" width="10" height="2" /><rect x="3" y="12" width="10" height="2" /></>,
  'i-check': <><rect x="3" y="8" width="2" height="2" /><rect x="5" y="10" width="2" height="2" /><rect x="7" y="8" width="2" height="2" /><rect x="9" y="6" width="2" height="2" /><rect x="11" y="4" width="2" height="2" /></>,
  'i-bolt': <><rect x="9" y="1" width="4" height="2" /><rect x="7" y="3" width="4" height="2" /><rect x="5" y="5" width="4" height="2" /><rect x="3" y="7" width="6" height="2" /><rect x="5" y="9" width="4" height="2" /><rect x="7" y="11" width="3" height="2" /><rect x="8" y="13" width="2" height="2" /></>,
  'i-chat': <><rect x="2" y="3" width="12" height="8" /><rect x="4" y="11" width="6" height="3" /><rect x="4" y="5" width="8" height="1" fill="#0b0210" /><rect x="4" y="7" width="6" height="1" fill="#0b0210" /></>,
  'i-heart': <><rect x="3" y="3" width="4" height="2" /><rect x="9" y="3" width="4" height="2" /><rect x="2" y="5" width="12" height="3" /><rect x="3" y="8" width="10" height="2" /><rect x="5" y="10" width="6" height="2" /><rect x="7" y="12" width="2" height="1" /></>,
  'i-globe': <><rect x="4" y="2" width="8" height="2" /><rect x="2" y="4" width="12" height="8" /><rect x="4" y="12" width="8" height="2" /><rect x="4" y="4" width="2" height="4" fill="#0b0210" /><rect x="10" y="4" width="2" height="4" fill="#0b0210" /><rect x="6" y="6" width="4" height="4" fill="#0b0210" /></>,
  'i-coin': <><rect x="6" y="2" width="4" height="2" /><rect x="4" y="4" width="8" height="2" /><rect x="3" y="6" width="10" height="4" /><rect x="4" y="10" width="8" height="2" /><rect x="6" y="12" width="4" height="2" /></>,
  'i-clock': <><rect x="6" y="2" width="4" height="2" /><rect x="4" y="6" width="8" height="6" /><rect x="6" y="8" width="2" height="4" fill="#0b0210" /></>,
};

function Icon({ id, cls = '' }: { id: string; cls?: string }) {
  return <svg className={`ico ${cls}`} viewBox="0 0 16 16" aria-hidden="true">{ICONS[id]}</svg>;
}

/* ---------- reveal при скролле ---------- */
function useReveal(dep: unknown) {
  useEffect(() => {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
      });
    }, { threshold: 0.12 });
    document.querySelectorAll('.about-page .rv').forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [dep]);
}

/* ---------- счётчик статистики ---------- */
function StatCounter({ to }: { to: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [val, setVal] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) { setVal(to); return; }

    let raf = 0, t0 = 0, settled = false;
    const finish = () => { settled = true; setVal(to); };
    // Страховка: если IntersectionObserver/rAF не отработали (headless, фоновая
    // вкладка) — конечное значение всё равно появится.
    const guard = window.setTimeout(finish, 1200);

    const io = new IntersectionObserver((entries) => {
      if (settled || !entries[0]?.isIntersecting) return;
      io.disconnect();
      const step = (ts: number) => {
        if (settled) return;
        if (!t0) t0 = ts;
        const p = Math.min((ts - t0) / 1100, 1);
        setVal(Math.round(to * (1 - Math.pow(1 - p, 3))));
        if (p < 1) raf = requestAnimationFrame(step);
        else finish();
      };
      raf = requestAnimationFrame(step);
    }, { threshold: 0.6 });
    io.observe(el);

    return () => { io.disconnect(); cancelAnimationFrame(raf); window.clearTimeout(guard); };
  }, [to]);
  return <div className="num" ref={ref}>{val}</div>;
}

/* ---------- слайдер «Топ новинки»: большой слайд + список справа ---------- */
// Обложки игр 18+ размыты: страница открыта всем, без подтверждения возраста.
function NewSlider({ slides }: { slides: AboutSlide[] }) {
  const [cur, setCur] = useState(0);
  const [paused, setPaused] = useState(false);
  const timer = useRef<number | null>(null);
  const count = slides.length;

  const go = (n: number) => setCur(((n % count) + count) % count);

  useEffect(() => {
    setCur(0);
  }, [count]);

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced || paused || count < 2) return;
    // отсчёт заново после каждого переключения: выбранный вручную слайд не перелистнётся сразу
    timer.current = window.setTimeout(() => setCur((c) => (c + 1) % count), 6000);
    return () => { if (timer.current) window.clearTimeout(timer.current); };
  }, [paused, count, cur]);

  const touchX = useRef<number | null>(null);
  const cleanCount = slides.filter((g) => !g.adult).length;
  const kicker = (g: AboutSlide, i: number) => (g.adult ? `18+ · Топ новинка #${i - cleanCount + 1}` : `Топ новинка #${i + 1}`);

  return (
    <section
      className="top-slider"
      aria-roledescription="слайдер"
      aria-label="Топ новинки"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div className="slider">
        <div
          className="slides"
          onTouchStart={(e) => { touchX.current = e.touches[0].clientX; setPaused(true); }}
          onTouchEnd={(e) => {
            if (touchX.current !== null) {
              const dx = e.changedTouches[0].clientX - touchX.current;
              if (Math.abs(dx) > 44) setCur((c) => (dx < 0 ? (c + 1) % count : (c - 1 + count) % count));
            }
            touchX.current = null;
            setPaused(false);
          }}
        >
          {slides.map((g, i) => (
            <article key={`${g.id}-${i}`} className={`slide${i === cur ? ' on' : ''}${g.adult ? ' adult' : ''}`} aria-hidden={i !== cur}>
              <img className="bg" src={g.cover} alt="" decoding="async" onError={artFallback(g)} />
              <div className="veil" />
              {g.adult && <span className="adult-mark">18+</span>}
              <div className="content">
                <span className={`s-kicker${g.adult ? ' ad' : ''}`}>{kicker(g, i)}</span>
                <div className="s-meta">
                  <span className="m-chip year">{g.year}</span>
                  <span className="m-chip age">{g.age}</span>
                  {g.tags.map((t) => <span className="m-chip" key={t}>{t}</span>)}
                </div>
                <h3>{g.title}</h3>
                {g.adult
                  ? <p className="s-desc">Обложка и описание видны в каталоге после подтверждения возраста.</p>
                  : <p className="s-desc">{g.desc}</p>}
                <div className="s-cta">
                  <Link className="btn solid" to={`/games/${g.id}`} tabIndex={i === cur ? 0 : -1}>Открыть в каталоге</Link>
                </div>
              </div>
            </article>
          ))}
        </div>
        <button className="arrow prev" type="button" aria-label="Предыдущая новинка" onClick={() => go(cur - 1)}>‹</button>
        <button className="arrow next" type="button" aria-label="Следующая новинка" onClick={() => go(cur + 1)}>›</button>
      </div>

      <div className="thumbs" role="tablist" aria-label="Новинки">
        {slides.map((g, i) => (
          <button
            key={`t-${g.id}-${i}`}
            type="button"
            role="tab"
            aria-selected={i === cur}
            className={`sl-thumb${i === cur ? ' on' : ''}${g.adult ? ' adult' : ''}`}
            onClick={() => go(i)}
          >
            <span className="pic">
              <img src={g.thumb || g.cover} alt="" loading="lazy" />
              {g.adult && <span className="lbl">18+</span>}
            </span>
            <span className="txt">
              <span className="t">{g.title}</span>
              <span className="m">{[g.year, g.age].filter(Boolean).join(' · ')}</span>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

/* ---------- ряд игр: те же карточки, что в каталоге лаунчера (tl-gcard) ---------- */
function GameRow({ title, icon, tone, items, allTo }: { title: string; icon: string; tone: string; items: AboutCard[]; allTo: string }) {
  const track = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ start: true, end: false });
  const update = () => {
    const el = track.current;
    if (!el) return;
    setEdge({ start: el.scrollLeft <= 4, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 4 });
  };
  useEffect(update, [items.length]);
  const page = (dir: number) => {
    const el = track.current;
    if (el) el.scrollBy({ left: dir * Math.max(el.clientWidth * 0.8, 240), behavior: 'smooth' });
  };
  if (!items.length) return null;
  return (
    <section className="g-row rv" aria-label={title}>
      <div className="g-row-head">
        <h2><span className="ico-wrap" style={{ color: tone }}><Icon id={icon} /></span>{title}</h2>
        <Link className="btn" to={allTo}>Смотреть все →</Link>
        <div className="nav">
          <button type="button" className="btn" onClick={() => page(-1)} disabled={edge.start} aria-label={`Назад: ${title}`}>‹</button>
          <button type="button" className="btn" onClick={() => page(1)} disabled={edge.end} aria-label={`Вперёд: ${title}`}>›</button>
        </div>
      </div>
      <div className="g-row-track" ref={track} onScroll={update}>
        {items.map((c) => (
          <Link className={`tl-gcard row-card${c.adult ? ' adult' : ''}`} to={`/games/${c.id}`} key={c.id} title={c.title}>
            <div className="thumb">
              <img src={c.img} alt="" loading="lazy" decoding="async" />
              {c.adult && <span className="lbl" aria-hidden="true">18+</span>}
            </div>
            <div className="badges2">
              {!c.adult && c.age && c.age !== '—' && <span className="tl-chip age">{c.age}</span>}
              {c.adult && <span className="tl-chip nsfw">NSFW</span>}
            </div>
            <div className="body">
              <h3 className="truncate">{c.title}</h3>
              <div className="dev truncate">{[c.year, c.genre].filter(Boolean).join(' · ') || '\u00a0'}</div>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}

/* ---------- секции контента ---------- */
const FEATS: { icon: string; h: string; p: string }[] = [
  { icon: 'i-download', h: 'Игры в одну кнопку', p: 'Скачивание, распаковка и запуск — лаунчер сам найдёт exe и поставит игру.' },
  { icon: 'i-bolt', h: 'Обновления сами', p: 'Вышла новая версия раздачи — придёт уведомление и обновление в один клик.' },
  { icon: 'i-heart', h: 'Вишлист', p: 'Добавь игру, которой ещё нет в каталоге, — сообщим, когда появится.' },
  { icon: 'i-users', h: 'Играть вместе', p: 'Видно, кто из друзей готов сыграть в ту же игру.' },
  { icon: 'i-chat', h: 'Чат и звонки', p: 'Сообщения, группы, голос и демонстрация экрана без сторонних программ.' },
  { icon: 'i-spark', h: 'Профиль-досье', p: 'Карта активности, ДНК игрока, значки и раскладка страницы как хочешь.' },
];

// Тарифы Lustre Pro — как в controllers/pro.go (proPlans) на сервере: меняются там — поправить здесь
const PRO_PLANS: { id: string; title: string; price: number; old?: number; note: string; hit?: string }[] = [
  { id: 'month', title: 'Месяц', price: 149, old: 249, note: '≈ 5 ₽ в день · +300 плодов изгнания' },
  { id: 'quarter', title: '3 месяца', price: 349, old: 447, note: '116 ₽ в месяц · −22% · до 450 плодов', hit: 'Хит' },
  { id: 'year', title: 'Год', price: 999, old: 1788, note: '83 ₽ в месяц · −44% · до 1 800 плодов', hit: 'Выгодно' },
];

const PRO_PERKS: [string, string][] = [
  ['Градиент ника', 'свой цвет или переливающийся градиент — в чате, комментариях и профиле'],
  ['Анимированные рамки', 'рамки только для Pro и своя рамка из картинки'],
  ['Pro-витрина в профиле', 'часы, топ недели и редкие достижения на видном месте'],
  ['Pro-оверлей в игре', 'FPS и нагрузка, гайды, достижения с таймером, галерея скриншотов'],
  ['Облачные сохранения', '2 ГБ и 20 версий на игру, важные можно закрепить'],
  ['Плоды изгнания каждый месяц', '150–300 плодов и двойной ежедневный бонус'],
  ['Крупные лимиты', 'больше групп, подборок и файлов в чате'],
  ['Ранний доступ', 'новые функции и ответ поддержки — первыми'],
];

const nf = (n: number) => new Intl.NumberFormat('ru-RU').format(n);

const FAQ: [string, string][] = [
  ['Лаунчер бесплатный?', 'Да. Все игры в каталоге бесплатны. Lustre Pro — это стиль и удобство, а не доступ к играм.'],
  ['Как работает пробная неделя Pro?', 'Одна неделя на аккаунт и устройство, нужна подтверждённая почта. Через неделю Pro просто выключится, если не оформить подписку.'],
  ['Нужна ли регистрация?', 'Для входа — да: email и пароль, плюс можно войти через Google, GitHub, Steam, itch.io или Telegram. Один аккаунт работает на всех платформах.'],
  ['Как обновляется лаунчер?', 'Автоматически: при запуске он сам скачивает новую версию и перезапускается. Ручные действия не нужны.'],
  ['Что такое плоды изгнания?', 'Внутренняя валюта Lustre: за неё берут рамки, темы, аватары и баннеры в магазине. Начисляется за активность, а с подпиской возвращается ещё и ежемесячной выплатой.'],
  ['Работает на Mac и Linux?', 'Сейчас десктоп-сборка — для Windows. Веб-версия работает в любом современном браузере на любой ОС, а для Android есть мобильное приложение (файл APK).'],
];

const PLAT_ROWS: [string, boolean, boolean, boolean][] = [
  ['Каталог, библиотека, профиль', true, true, true],
  ['Чат и сообщества', true, true, true],
  ['Звонки и демонстрация экрана', true, true, false],
  ['Загрузка и запуск игр', true, false, false],
  ['Магазин и подписка Pro', true, true, true],
  ['Push-уведомления', false, false, true],
  ['Подтверждение входа с телефона', false, false, true],
];

export default function AboutPage() {
  const [data, setData] = useState<AboutData | null>(null);

  useEffect(() => {
    let alive = true;
    loadLive()
      .then((live) => { if (alive) setData(live); })
      .catch(() => { if (alive) setData(FALLBACK_DATA); });
    return () => { alive = false; };
  }, []);

  useReveal(data);

  const stats = [
    { to: data?.total || 0, label: 'игр в каталоге' },
    { to: data?.adultCount || 0, label: 'игр 18+' },
    { to: 3, label: 'платформы' },
    { to: 0, label: 'рублей за игры', fixed: true },
  ];

  return (
    <div className="about-page bg-[#060309] min-h-screen w-full overflow-x-hidden">
      <div className="max-w-[1240px] mx-auto px-4 pb-10">

        {/* ==================== HERO: обещание слева, Pro справа ==================== */}
        <section className="hero rv">
          <div className="sweep" />
          <div className="hero-grid">
            <div className="hero-main">
              <span className="kicker"><span className="dot" /> Игровой лаунчер · бесплатно</span>
              <h1>ТВОИ ИГРЫ.<br /><span className="grad-text">ТВОЁ ОБЩЕНИЕ. ТВОЙ СТИЛЬ.</span></h1>
              <p className="sub">
                Каталог бесплатных игр, установка и обновление в одну кнопку, чат, звонки и профиль,
                который хочется показывать.
              </p>

              <div className="cta-row">
                <a className="btn solid big shine" href={downloadWindowsUrl()}>
                  <Icon id="i-download" cls="sm" /> Скачать для Windows
                </a>
                <a className="btn big" href={downloadAndroidUrl()}>
                  <Icon id="i-phone" cls="sm" /> Android · APK
                </a>
              </div>

              <div className="hero-chips">
                <span className="hero-chip"><Icon id="i-monitor" cls="sm" /> {data?.total ? `${nf(data.total)} игр в каталоге` : 'каталог игр'}</span>
                <span className="hero-chip"><Icon id="i-chat" cls="sm" /> чат и звонки</span>
                <span className="hero-chip"><Icon id="i-globe" cls="sm" /> Windows · веб · Android</span>
              </div>
            </div>

            <aside className="pro-card" aria-label="Lustre Pro">
              <span className="pro-shine" aria-hidden="true" />
              <span className="pro-tag">★ LUSTRE PRO</span>
              <p className="pro-big">7 дней бесплатно</p>
              <p className="pro-sub">Градиент ника, анимированные рамки, Pro-оверлей в игре и облако на 2 ГБ сохранений.</p>
              <ul>
                <li><Icon id="i-check" cls="sm" /> для пробы нужна только почта</li>
                <li><Icon id="i-check" cls="sm" /> дальше — от 83 ₽ в месяц</li>
              </ul>
              <Link className="btn gold big" to="/subscriptions">Попробовать Pro</Link>
            </aside>
          </div>
        </section>

        {/* ==================== LUSTRE PRO ==================== */}
        <section id="pro" className="pro-block rv" aria-labelledby="pro-title">
          <span className="pro-shine" aria-hidden="true" />
          <div className="pro-head">
            <div>
              <span className="pro-kicker">Подписка</span>
              <h2 id="pro-title">★ LUSTRE PRO</h2>
              <p>Игры в Lustre бесплатны всегда. Pro — это стиль, удобство и больше возможностей для тех, кто играет каждый день.</p>
            </div>
            <span className="pro-trial">Первая неделя — бесплатно</span>
          </div>

          <div className="plans">
            {PRO_PLANS.map((p) => (
              <div className={`plan${p.id === 'quarter' ? ' hit' : ''}`} key={p.id}>
                {p.hit && <span className="badge">{p.hit}</span>}
                <span className="name">{p.title}</span>
                <span className="price">{nf(p.price)} ₽{p.old && <s>{nf(p.old)} ₽</s>}</span>
                <span className="note">{p.note}</span>
                <Link className={`btn ${p.id === 'quarter' ? 'gold' : 'gold-ghost'}`} to="/subscriptions">Оформить</Link>
              </div>
            ))}
          </div>

          <ul className="perks">
            {PRO_PERKS.map(([b, hint]) => (
              <li key={b}>
                <Icon id="i-check" cls="sm" />
                <span><b>{b}</b><span className="hint">{hint}</span></span>
              </li>
            ))}
          </ul>

          <div className="pro-foot">
            <Link className="btn gold big" to="/subscriptions">★ 7 дней Pro бесплатно</Link>
            <span>Отключить можно в любой момент. Pro не открывает игры — все игры и так бесплатны.</span>
          </div>
        </section>

        {/* ==================== ЦИФРЫ ==================== */}
        <div className="stats">
          {stats.map((s) => (
            <div className="stat rv" key={s.label}>
              {s.fixed ? <div className="num">{s.to}</div> : <StatCounter to={s.to} />}
              <div className="lbl">{s.label}</div>
            </div>
          ))}
        </div>

        {/* ==================== ТОП НОВИНКИ ==================== */}
        <h2 className="row-title"><span className="ico-wrap"><Icon id="i-spark" /></span>Топ новинки</h2>
        {data
          ? <NewSlider slides={data.slides} />
          : <section className="slider"><div className="slides"><article className="slide on"><div className="content"><span className="s-kicker">Загрузка…</span></div></article></div></section>}

        {/* ==================== РЯДЫ ИГР ==================== */}
        {data && (
          <>
            <GameRow title="Новинки по дате выхода" icon="i-bolt" tone="var(--pink)" items={data.rowNew} allTo="/store?sort=date-new" />
            <GameRow title="Недавно добавлены" icon="i-box" tone="var(--cyan2, #22d3ee)" items={data.rowAdded} allTo="/store?sort=added-new" />
            <GameRow title="Новинки 18+" icon="i-heart" tone="#ff5c8a" items={data.rowAdult} allTo="/store?sort=date-new&kind=adult" />
          </>
        )}

        {/* ==================== ПОЧЕМУ LUSTRE ==================== */}
        <div className="sec-title">Почему Lustre</div>
        <div className="feat-grid">
          {FEATS.map((f) => (
            <div className="feat rv" key={f.h}>
              <div className="glyph"><Icon id={f.icon} cls="lg" /></div>
              <h3>{f.h}</h3>
              <p>{f.p}</p>
            </div>
          ))}
        </div>

        {/* ==================== ГДЕ ДОСТУПНО ==================== */}
        <div className="sec-title">Где доступно</div>
        <div className="table-scroll rv">
          <table className="plat">
            <thead>
              <tr>
                <th>Возможность</th>
                <th className="us">Десктоп (Windows)</th>
                <th>Веб-версия</th>
                <th>Мобильное</th>
              </tr>
            </thead>
            <tbody>
              {PLAT_ROWS.map(([name, d, w, m]) => (
                <tr key={name}>
                  <td className="f">{name}</td>
                  {[d, w, m].map((v, i) => (
                    <td key={i} className={v ? 'yes' : 'no'}>
                      {v ? <Icon id="i-check" cls="sm" /> : '—'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="meta" style={{ marginTop: 12, fontFamily: 'var(--f-term)', fontSize: 15, color: 'var(--muted-2)' }}>
            Веб-версия: <a href="https://lustrehub.pro" style={{ color: 'var(--pink)' }}>lustrehub.pro</a> — работает в браузере, без установки.
          </p>
        </div>

        {/* ==================== СКАЧАТЬ ==================== */}
        <div className="sec-title">Скачать</div>
        <div className="dl-grid">
          <div className="dl rv">
            <span className="os"><Icon id="i-monitor" cls="sm" /> Windows · десктоп-лаунчер</span>
            <h3>Lustre для Windows</h3>
            <p>Полная версия лаунчера: каталог, загрузка и запуск игр, звонки, оверлей и вся кастомизация. Устанавливается один раз — дальше обновляется автоматически.</p>
            <span className="meta">Всегда актуальная версия · весит около 135 МБ</span>
            <a className="btn solid shine" href={downloadWindowsUrl()}>
              <Icon id="i-download" cls="sm" /> Скачать лаунчер
            </a>
          </div>
          <div className="dl rv">
            <span className="os"><Icon id="i-phone" cls="sm" /> Android · мобильное приложение</span>
            <h3>Lustre для телефона</h3>
            <p>Пуши о сообщениях и звонках, подтверждение входа в аккаунт и доступ к чатам с кармана. Входи в аккаунт и следи за уведомлениями где угодно.</p>
            <span className="meta">Файл APK · при установке разрешите установку из этого источника</span>
            <a className="btn solid shine" href={downloadAndroidUrl()}>
              <Icon id="i-download" cls="sm" /> Скачать APK
            </a>
          </div>
        </div>

        {/* ==================== FAQ ==================== */}
        <div className="sec-title">Вопросы</div>
        <div className="faq rv">
          {FAQ.map(([q, a]) => (
            <details key={q}>
              <summary>{q} <span className="plus">+</span></summary>
              <div className="ans">{a}</div>
            </details>
          ))}
        </div>

        {/* ==================== ФИНАЛЬНЫЙ CTA ==================== */}
        <section className="final rv">
          <h2>ХВАТИТ ЧИТАТЬ. <span className="grad-text">ПОРА ИГРАТЬ.</span></h2>
          <p>Скачай Lustre — и забери неделю Pro бесплатно.</p>
          <div className="cta-row center">
            <a className="btn solid big shine" href={downloadWindowsUrl()}>
              <Icon id="i-download" cls="sm" /> Скачать Lustre
            </a>
            <Link className="btn gold big" to="/subscriptions">★ Попробовать Pro</Link>
          </div>
        </section>

        {/* ==================== FOOTER ==================== */}
        <footer className="ab-footer">
          <div className="status">SYSTEM STATUS: <b>ONLINE</b><br />LAUNCHER · WINDOWS / WEB / ANDROID SOON</div>
          <OfficialLinks />
          <div className="keep">KEEP GOING.EXE</div>
          <DocLinks className="basis-full" />
        </footer>
      </div>
    </div>
  );
}
