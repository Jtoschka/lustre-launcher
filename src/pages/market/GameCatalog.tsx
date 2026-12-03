import { useState, useMemo, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Loader2, AlertTriangle, RefreshCw } from 'lucide-react';
import { motion } from 'framer-motion';
import api from '../../api';
import { useSettings } from '../../context/SettingsContext';
import { useAdultConsent } from '../../components/AdultGate/AdultGate';
import type { SortKey } from './types';
import { compileQuery, scoreGame } from '../../utils/gameSearch';
import {
  containerVariantsFor, AGE_ORDER, CONTENT_TAG_MAP, releaseTime, titleCollator,
  STORE_VIEW_KEY, STORE_FROM_GAME_KEY, readSavedView, markLeavingToGame, SORT_OPTIONS,
} from './constants';
import CatalogFilters from './components/catalog/CatalogFilters';
import CatalogToolbar from './components/catalog/CatalogToolbar';
import CatalogPagination from '../../components/ui/Pagination';
import GameCard from './components/catalog/GameCard';
import GameHoverPreview from '../../components/GameHoverPreview';
import StoreHero from './components/catalog/StoreHero';
import { EMPTY_EXTRA, extraActive, extraChips, matchExtra, sourceKinds, type ExtraFilters, type GameKind, readSavedKind, saveKind } from './components/catalog/extraFilters';
import CatalogKindTabs from './components/catalog/CatalogKindTabs';

type TagInfo = { name: string; category: string };

// Каталог на время сеанса: повторное открытие магазина — мгновенно, без перекачивания всего списка
const CATALOG_TTL_MS = 10 * 60 * 1000;
let catalogCache: { games: any[]; total: number; langs: string[]; tags: TagInfo[]; at: number } | null = null;

export const GameCatalog: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { getStoreFilters, getAgeRating, getHideAdult } = useSettings();

  // вид восстанавливаем только при возврате из игры (читаем один раз при маунте)
  const [initial] = useState(() => {
    const saved = readSavedView();
    return sessionStorage.getItem(STORE_FROM_GAME_KEY) === '1' && saved ? saved : null;
  });

  const [games, setGames] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false); // фоновая догрузка остальных страниц
  const [loadError, setLoadError] = useState(false);
  // часть страниц так и не загрузилась (сеть) — показываем предупреждение с повтором
  const [incomplete, setIncomplete] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  // Общее число игр в каталоге — из X-Total-Count первого ответа
  const [totalCount, setTotalCount] = useState<number | null>(null);

  const [searchQuery, setSearchQuery] = useState<string>(initial?.searchQuery ?? '');
  const [selectedRating, setSelectedRating] = useState<string>(initial?.selectedRating ?? '');
  const [selectedTags, setSelectedTags] = useState<string[]>(initial?.selectedTags ?? []);
  const [selectedLang, setSelectedLang] = useState<string>(initial?.selectedLang ?? '');
  // ?sort=date-new — ссылки «Смотреть все» со страницы «О Lustre»; иначе — сохранённая сортировка
  const urlSort = searchParams.get('sort') as SortKey | null;
  const [sortBy, setSortBy] = useState<SortKey>(
    urlSort && SORT_OPTIONS.some((o) => o.value === urlSort) ? urlSort : (initial?.sortBy ?? 'added-new'),
  );
  const [extra, setExtra] = useState<ExtraFilters>({ ...EMPTY_EXTRA, ...(initial?.extra || {}) });
  // Раздел каталога: все / обычные / NSFW. ?kind= из ссылок («Новинки 18+» на «О Lustre»),
  // иначе — вид при возврате из игры, иначе — последний выбранный раздел
  const urlKind = searchParams.get('kind');
  const [kind, setKindState] = useState<GameKind>(() => {
    if (urlKind === 'regular' || urlKind === 'adult') return urlKind;
    const k = initial?.kind ?? initial?.extra?.kind;
    return k === 'regular' || k === 'adult' || k === '' ? k : readSavedKind();
  });
  const patchExtra = (patch: Partial<ExtraFilters>) => setExtra((f) => ({ ...f, ...patch }));
  // id игр из библиотеки — для «Скрыть игры из моей библиотеки» (грузим при включении)
  const [owned, setOwned] = useState<Set<number>>(new Set());

  const [page, setPage] = useState<number>(initial?.page ?? 1);
  // размеры страниц кратны 3 (три колонки сетки); старое сохранённое 20 → 24
  const [pageSize, setPageSize] = useState<number>([12, 24, 36, 48].includes(initial?.pageSize) ? initial.pageSize : 24);
  const [view, setView] = useState<'grid' | 'list'>(initial?.view === 'list' ? 'list' : 'grid');
  const mainRef = useRef<HTMLDivElement>(null);

  const [tags, setTags] = useState<TagInfo[]>([]);
  const [allLanguages, setAllLanguages] = useState<string[]>([]);

  // Флаг «вышли из каталога в игру» потребляем один раз при маунте
  useEffect(() => {
    sessionStorage.removeItem(STORE_FROM_GAME_KEY);
  }, []);

  // Поиск/тег из верхней навигации магазина (/store?q=… или /store?tag=…):
  // применяем и убираем из адреса, чтобы «назад» не возвращал старый фильтр
  useEffect(() => {
    const q = searchParams.get('q');
    const tag = searchParams.get('tag');
    if (q === null && tag === null) return;
    // переход из шапки — новый поиск: прежние фильтры сбрасываем
    setSearchQuery(q ?? '');
    if (q?.trim()) setSortBy('relevance');
    setSelectedTags(tag ? [tag] : []);
    setSelectedRating('');
    setSelectedLang('');
    setExtra(EMPTY_EXTRA);
    setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams]);

  // Зеркало view-state в ref: cleanup эффекта видит state первого рендера
  const viewRef = useRef<Record<string, any>>({});
  viewRef.current = {
    page, searchQuery, selectedRating, selectedTags, selectedLang, sortBy, pageSize, view, extra, kind,
    savedAt: Date.now(),
  };
  useEffect(() => () => {
    try {
      sessionStorage.setItem(STORE_VIEW_KEY, JSON.stringify(viewRef.current));
    } catch { /* переполнение sessionStorage — не критично */ }
  }, []);

  useEffect(() => {
    // Отмена при уходе со страницы: рвём запросы и запрещаем записи в стейт
    const controller = new AbortController();
    const signal = controller.signal;
    let cancelled = false;

    const PAGE = 100;
    const CONCURRENCY = 3; // одновременных фоновых чанков

    const langs = new Set<string>();
    const collectLangs = (list: any[]) => {
      list.forEach((g: any) => g.languages?.forEach((l: any) => l?.name && langs.add(l.name)));
    };
    const sortedLangs = () => Array.from(langs).sort((a, b) => titleCollator.compare(a, b));

    // Страница каталога с повторами: на нестабильной сети запрос иногда обрывается,
    // и раньше такая страница (до 100 игр) молча пропадала из каталога.
    // view=catalog — облегчённые карточки (без magnet-ссылок, полного описания и требований).
    const fetchPage = async (offset: number) => {
      for (let attempt = 0; ; attempt++) {
        try {
          return await api.get('/games/', { params: { limit: PAGE, offset, sort: 'added-new', view: 'catalog' }, signal });
        } catch (err) {
          if (cancelled || signal.aborted || attempt >= 2) throw err;
          await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
        }
      }
    };

    const load = async () => {
      // свежий каталог из этого сеанса — показываем сразу
      if (catalogCache && Date.now() - catalogCache.at < CATALOG_TTL_MS && reloadKey === 0) {
        setGames(catalogCache.games);
        setTotalCount(catalogCache.total);
        setAllLanguages(catalogCache.langs);
        setTags(catalogCache.tags);
        setLoading(false);
        return;
      }
      setLoading(true);
      setLoadError(false);
      setIncomplete(false);
      try {
        const [firstRes, tagsRes] = await Promise.all([
          fetchPage(0),
          api.get('/tags/', { signal }).catch(() => ({ data: [] })),
        ]);
        if (cancelled) return;
        const firstChunk: any[] = Array.isArray(firstRes.data) ? firstRes.data : [];
        const total = Number(firstRes.headers?.['x-total-count']) || firstChunk.length;
        const tagList: TagInfo[] = ((tagsRes.data || []) as any[])
          .map((t) => ({ name: t.name as string, category: (t.category as string) || 'regular' }))
          .sort((a, b) => titleCollator.compare(a.name, b.name));
        setTotalCount(total);
        setGames(firstChunk);
        collectLangs(firstChunk);
        setAllLanguages(sortedLangs());
        setTags(tagList);
        setLoading(false);

        // Остальные страницы — в фоне, а в список кладём один раз, когда пришли все:
        // раньше каждая порция перестраивала уже открытую страницу, и игры менялись на глазах
        const offsets: number[] = [];
        for (let o = PAGE; o < total; o += PAGE) offsets.push(o);
        const chunks = new Map<number, any[]>([[0, firstChunk]]);
        if (offsets.length > 0) {
          setLoadingMore(true);
          let failed = false;
          const queue = [...offsets];
          const worker = async () => {
            while (!cancelled && queue.length > 0) {
              const offset = queue.shift() as number;
              try {
                const res = await fetchPage(offset);
                const chunk: any[] = Array.isArray(res.data) ? res.data : [];
                collectLangs(chunk);
                chunks.set(offset, chunk);
              } catch {
                if (cancelled || signal.aborted) return;
                failed = true; // страница не загрузилась и после повторов — берём следующую
              }
            }
          };
          await Promise.all(Array.from({ length: Math.min(CONCURRENCY, offsets.length) }, () => worker()));
          if (cancelled) return;
          if (failed) setIncomplete(true);
        }
        // порядок — как на сервере (по смещению); дубликаты возможны, если каталог менялся между запросами
        const seen = new Set<number>();
        const all = [...chunks.keys()].sort((a, b) => a - b).flatMap((o) => chunks.get(o) || [])
          .filter((g) => (seen.has(g.ID) ? false : (seen.add(g.ID), true)));
        const langList = sortedLangs();
        setGames(all);
        setAllLanguages(langList);
        catalogCache = { games: all, total, langs: langList, tags: tagList, at: Date.now() };
      } catch (err) {
        if (cancelled) return;
        console.error('Failed to load catalog:', err);
        setLoadError(true);
      } finally {
        if (!cancelled) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    };

    load();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [reloadKey]);

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  };

  // Любое изменение фильтров/сортировки/размера страницы — на первую страницу.
  // Первый прогон пропускаем, чтобы не затереть страницу, восстановленную после возврата из игры.
  const isFirstFilterRun = useRef(true);
  useEffect(() => {
    if (isFirstFilterRun.current) { isFirstFilterRun.current = false; return; }
    setPage(1);
  }, [searchQuery, selectedRating, selectedTags, selectedLang, sortBy, pageSize, extra]);

  useEffect(() => {
    if (!extra.hideOwned) return;
    let alive = true;
    api.get('/library/')
      .then(({ data }) => { if (alive) setOwned(new Set((data || []).map((e: any) => Number(e.game_id)))); })
      .catch(() => { /* гость или нет сети — фильтр ничего не скрывает */ });
    return () => { alive = false; };
  }, [extra.hideOwned]);

  // разработчики и издатели каталога — для фильтра «Разработчик»; источники — какие вообще есть
  const developers = useMemo(() => {
    const set = new Set<string>();
    for (const g of games) { if (g.developer) set.add(g.developer); if (g.publisher) set.add(g.publisher); }
    return Array.from(set).sort((a, b) => titleCollator.compare(a, b));
  }, [games]);
  const sourceKindsAll = useMemo(() => {
    const set = new Set<string>();
    for (const g of games) sourceKinds(g).forEach((k) => set.add(k));
    return Array.from(set);
  }, [games]);

  // При смене страницы прокручиваем к началу каталога (но не при открытии страницы)
  const isFirstPageRun = useRef(true);
  useEffect(() => {
    if (isFirstPageRun.current) { isFirstPageRun.current = false; return; }
    mainRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [page]);

  const clearFilters = () => {
    setSearchQuery('');
    setSelectedRating('');
    setSelectedTags([]);
    setSelectedLang('');
    setExtra((f) => ({ ...EMPTY_EXTRA, tagMode: f.tagMode }));
  };

  const hasFilters = !!(searchQuery || selectedRating || selectedTags.length > 0 || selectedLang || extraActive(extra));

  const matchedGames = useMemo(() => {
    const contentFilters = getStoreFilters();
    const maxAge = AGE_ORDER[getAgeRating()] ?? 18;
    const hideAdult = getHideAdult();

    const blockedTags: string[] = [];
    for (const [category, enabled] of Object.entries(contentFilters)) {
      if (enabled && CONTENT_TAG_MAP[category]) blockedTags.push(...CONTENT_TAG_MAP[category]);
    }
    // умный поиск (опечатки, раскладка, транслит, порядок слов) — utils/gameSearch.ts
    const compiled = searchQuery.trim() ? compileQuery(searchQuery.trim()) : null;
    const scores = new Map<unknown, number>();

    const result = games.filter((game) => {
      // 0. Игры для взрослых (настройка магазина)
      if (hideAdult && game.is_adult) return false;

      // 1. Возрастной рейтинг из настроек магазина
      if ((AGE_ORDER[game.age_rating] ?? 0) > maxAge) return false;

      // 2. Фильтр контента из настроек — только по тегам. Название и описание не проверяем:
      //    слово «NSFW» в названии прятало отдельные игры 18+ (остальные, без него, были видны),
      //    а для 18+ уже есть своя пометка is_adult и подтверждение возраста.
      if (blockedTags.length > 0) {
        const gameTagNames: string[] = game.tags?.map((t: any) => String(t.name).toLowerCase()) || [];
        for (const blocked of blockedTags) {
          if (gameTagNames.some((t) => t.includes(blocked))) return false;
        }
      }

      // 3. Пользовательские фильтры
      if (compiled) {
        const score = scoreGame(game, compiled);
        if (score <= 0) return false;
        scores.set(game, score);
      }
      if (selectedRating && game.age_rating !== selectedRating) return false;
      if (selectedTags.length > 0) {
        const gameTagNames = game.tags?.map((t: any) => t.name) || [];
        const has = (tag: string) => gameTagNames.includes(tag);
        if (extra.tagMode === 'any' ? !selectedTags.some(has) : !selectedTags.every(has)) return false;
      }
      if (!matchExtra(game, extra, owned)) return false;
      if (selectedLang) {
        const gameLangNames = game.languages?.map((l: any) => l.name) || [];
        if (!gameLangNames.includes(selectedLang)) return false;
      }
      return true;
    });

    // игры без даты выхода — всегда в конце (раньше NaN ломал сортировку)
    const byDate = (a: any, b: any, dir: 1 | -1) => {
      const ta = releaseTime(a.release_date);
      const tb = releaseTime(b.release_date);
      if (ta === null && tb === null) return 0;
      if (ta === null) return 1;
      if (tb === null) return -1;
      return (ta - tb) * dir;
    };
    result.sort((a, b) => {
      switch (sortBy) {
        case 'title-asc': return titleCollator.compare(a.title || '', b.title || '');
        case 'title-desc': return titleCollator.compare(b.title || '', a.title || '');
        case 'date-new': return byDate(a, b, -1);
        case 'date-old': return byDate(a, b, 1);
        case 'added-new': return (b.ID || 0) - (a.ID || 0);
        case 'added-old': return (a.ID || 0) - (b.ID || 0);
        // без запроса «по релевантности» = сначала новые
        case 'relevance': return ((scores.get(b) || 0) - (scores.get(a) || 0)) || (b.ID || 0) - (a.ID || 0);
        default: return 0;
      }
    });
    return result;
  }, [games, searchQuery, selectedRating, selectedTags, selectedLang, sortBy, extra, owned, getStoreFilters, getAgeRating, getHideAdult]);

  // Игры 18+ скрыты, пока возраст не подтверждён: окно на входе в каталог закрывало
  // магазин новым посетителям и поисковикам. Подтверждение — по кнопке в плашке.
  const { confirmed: adultConfirmed, request: requestAdult } = useAdultConsent();
  const filteredGamesAll = useMemo(
    () => (adultConfirmed ? matchedGames : matchedGames.filter((g: any) => !g.is_adult)),
    [matchedGames, adultConfirmed],
  );
  const hideAdultSetting = getHideAdult();
  // «Скрывать 18+» в настройках: раздела NSFW нет, выбранный ранее показывает всё
  const effKind: GameKind = hideAdultSetting && kind === 'adult' ? '' : kind;
  const setKind = (k: GameKind) => {
    setKindState(k);
    saveKind(k);
    setPage(1);
    if (k === 'adult' && !adultConfirmed) requestAdult({ stay: true });
  };
  const adultMatched = useMemo(() => matchedGames.filter((g: any) => g.is_adult).length, [matchedGames]);
  const kindCounts = {
    '': adultConfirmed ? matchedGames.length : matchedGames.length - adultMatched,
    regular: matchedGames.length - adultMatched,
    adult: adultMatched,
  };
  const kindGames = useMemo(
    () => (effKind ? filteredGamesAll.filter((g: any) => !!g.is_adult === (effKind === 'adult')) : filteredGamesAll),
    [filteredGamesAll, effKind],
  );
  const hiddenAdult = effKind === 'regular' ? 0 : matchedGames.length - filteredGamesAll.length;
  const filteredGames = kindGames;

  const loadedPages = Math.max(1, Math.ceil(filteredGames.length / pageSize));
  // Пока каталог догружается, номера страниц считаем по полному числу игр, а открытую страницу,
  // до которой список ещё не дошёл, не подменяем последней загруженной — показываем «Загружаем…»
  const totalPages = loadingMore && !hasFilters && totalCount
    ? Math.max(loadedPages, Math.ceil(totalCount / pageSize))
    : loadedPages;
  const currentPage = Math.min(page, totalPages);
  const pagedGames = useMemo(
    () => filteredGames.slice((currentPage - 1) * pageSize, currentPage * pageSize),
    [filteredGames, currentPage, pageSize]
  );
  const gridVariants = useMemo(() => containerVariantsFor(pagedGames.length), [pagedGames.length]);

  if (loading) {
    return (
      // Скелетон вместо спиннера: сетка «проступает» на месте будущих карточек
      <div className="flex flex-col lg:flex-row gap-8" aria-busy="true" aria-label="Загружаем каталог…">
        <div className="hidden lg:flex flex-col gap-3 w-[260px] shrink-0">
          {Array.from({ length: 7 }, (_, i) => (
            <div key={i} className="fx-skel h-8 border border-[var(--line)]" style={{ animationDelay: `${i * 0.08}s` }} />
          ))}
        </div>
        <div className="flex-1 min-w-0">
          <div className="tl-sec-head">
            <span className="bar" />
            <span className="tl-head text-[10px] font-bold uppercase tracking-[0.3em] text-accent">Загружаем каталог…</span>
            <span className="line" />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-5">
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="border border-[var(--line)] bg-[var(--panel)] animate-in fade-in" style={{ animationDelay: `${i * 60}ms` }}>
                <div className="fx-skel aspect-[460/215]" />
                <div className="p-3 flex flex-col gap-2">
                  <div className="fx-skel h-3 w-3/4" />
                  <div className="fx-skel h-3 w-1/2" />
                  <div className="fx-skel h-8 w-full mt-2" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (loadError && games.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-20 gap-4 text-center">
        <AlertTriangle size={36} className="text-red-400" />
        <p className="tl-term text-[16px] tl-muted">Не удалось загрузить каталог. Проверьте подключение к интернету.</p>
        <button type="button" onClick={() => setReloadKey((k) => k + 1)} className="tl-btn solid">
          <RefreshCw size={14} /> Повторить
        </button>
      </div>
    );
  }

  const openGame = (game: any) => {
    markLeavingToGame(); // при возврате из игры каталог восстановит страницу/фильтры
    navigate(`/games/${game.ID}`);
  };

  return (
    <>
    {/* Витрина — только на «чистом» каталоге: при поиске/фильтрах она мешает результатам */}
    {!hideAdultSetting && <CatalogKindTabs value={effKind} counts={kindCounts} onChange={setKind} />}
    {!hasFilters && currentPage === 1 && <StoreHero games={filteredGames} onOpen={openGame} />}
    <div className="flex flex-col lg:flex-row gap-8 animate-in fade-in duration-700">
      <CatalogFilters
        hasFilters={hasFilters}
        clearFilters={clearFilters}
        selectedRating={selectedRating}
        onChangeRating={setSelectedRating}
        tags={tags}
        selectedTags={selectedTags}
        onToggleTag={toggleTag}
        allLanguages={allLanguages}
        selectedLang={selectedLang}
        onChangeLang={setSelectedLang}
        hideAdult={getHideAdult()}
        extra={extra}
        onChangeExtra={patchExtra}
        developers={developers}
        sourceKinds={sourceKindsAll}
      />

      <main ref={mainRef} className="flex-1 min-w-0 scroll-mt-6">
        <div className="tl-sec-head">
          <span className="bar" />
          <h2>КАТАЛОГ</h2>
          <span className="count whitespace-nowrap">// {filteredGames.length} из {new Intl.NumberFormat('ru-RU').format(totalCount ?? games.length)}</span>
          {loadingMore && (
            <span className="count flex items-center gap-1.5" style={{ color: 'var(--pink)' }}>
              <Loader2 size={11} className="animate-spin" /> догружаем
            </span>
          )}
          {incomplete && !loadingMore && (
            <span className="count flex items-center gap-1.5 whitespace-nowrap" style={{ color: '#fbbf24' }} title="Часть страниц каталога не загрузилась из-за сети">
              <AlertTriangle size={11} /> не всё загрузилось ·
              <button type="button" onClick={() => setReloadKey((k) => k + 1)} className="underline hover:text-white">
                повторить
              </button>
            </span>
          )}
          <span className="line" />
          <span className="tag">STORE</span>
        </div>

        {hiddenAdult > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4 px-4 py-3 border border-[var(--line)] bg-[rgb(var(--accent-rgb)/.06)]">
            <span className="tl-term text-[16px] text-[var(--muted)]">
              Скрыто игр 18+: <b className="text-white font-normal">{hiddenAdult}</b>
            </span>
            <button type="button" className="tl-btn" onClick={() => requestAdult({ stay: true })}>
              Показать — мне есть 18
            </button>
          </div>
        )}

        <CatalogToolbar
          searchQuery={searchQuery}
          onChangeSearch={(value) => {
            // начали искать — сортируем по релевантности; очистили поиск — возвращаем «новые»
            if (!searchQuery.trim() && value.trim() && sortBy === 'added-new') setSortBy('relevance');
            if (!value.trim() && sortBy === 'relevance') setSortBy('added-new');
            setSearchQuery(value);
          }}
          sortBy={sortBy}
          onChangeSort={setSortBy}
          selectedRating={selectedRating}
          onClearRating={() => setSelectedRating('')}
          selectedTags={selectedTags}
          onToggleTag={toggleTag}
          selectedLang={selectedLang}
          onClearLang={() => setSelectedLang('')}
          onClearAll={clearFilters}
          extraChips={extraChips(extra, patchExtra)}
          pageSize={pageSize}
          onChangePageSize={setPageSize}
          view={view}
          onChangeView={setView}
        />

        <motion.div
          variants={gridVariants}
          initial="hidden"
          animate="visible"
          key={`${effKind}-${sortBy}-${selectedRating}-${selectedTags.join(',')}-${selectedLang}-${JSON.stringify(extra)}-${view}-${currentPage}-${pageSize}`}
          className={view === 'grid' ? 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-5' : 'flex flex-col gap-4'}
        >
          {pagedGames.length > 0 ? (
            pagedGames.map((game) => (
              <GameHoverPreview key={game.ID} game={game}>
                <GameCard
                  game={game}
                  view={view}
                  onClick={() => {
                    markLeavingToGame(); // при возврате из игры каталог восстановит страницу/фильтры
                    navigate(`/games/${game.ID}`);
                  }}
                />
              </GameHoverPreview>
            ))
          ) : (
            <div className="col-span-full text-center py-24">
              {loadingMore ? (
                <p className="tl-term text-[16px] text-[var(--muted)] flex items-center justify-center gap-2">
                  <Loader2 size={16} className="animate-spin text-accent" /> Ищем в остальной части каталога…
                </p>
              ) : (
                <>
                  <p className="tl-term text-[16px] text-[var(--muted)] uppercase tracking-[0.1em] mb-4">
                    {games.length === 0
                      ? 'В каталоге пока нет игр'
                      : effKind === 'adult' && !adultConfirmed
                        ? 'Игры 18+ видны после подтверждения возраста'
                        : 'Нет игр по вашим фильтрам'}
                  </p>
                  {hasFilters && (
                    <button type="button" onClick={clearFilters} className="tl-btn ghost">Сбросить все фильтры</button>
                  )}
                  {!hasFilters && games.length > 0 && !(effKind === 'adult' && !adultConfirmed) && (
                    <p className="tl-term text-[14px] text-[var(--muted-2)]">
                      Часть игр может быть скрыта фильтрами контента в настройках магазина.
                    </p>
                  )}
                </>
              )}
            </div>
          )}
        </motion.div>

        <CatalogPagination page={currentPage} totalPages={totalPages} onChange={setPage} />

        <footer className="tl-footer">
          <div className="status">SYSTEM STATUS: <b>ONLINE</b><br />{loadingMore ? 'CATALOG SYNCING' : 'CATALOG SYNCED'}</div>
          <div className="left">
            <span className="keep">KEEP GOING.EXE</span>
            <div className="tl-barcode">
              {Array.from({ length: 20 }).map((_, i) => <i key={i} />)}
            </div>
          </div>
        </footer>
      </main>
    </div>
    </>
  );
};
