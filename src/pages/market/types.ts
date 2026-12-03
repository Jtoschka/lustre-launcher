export interface GameMedia {
  id: number;
  url: string;
  is_video: boolean;
  /** обложка видео (кадр из Steam, превью YouTube) */
  thumbnail?: string;
}

export interface Requirement {
  id: number;
  type: string;
  os: string;
  processor: string;
  graphics_card: string;
  ram: string;
  storage: string;
}

export interface GameLanguage {
  id: number;
  name: string;
  interface: boolean;
  audio: boolean;
  subtitles: boolean;
}

export interface Tag {
  id: number;
  name: string;
}

export type GameSourceKind = 'torrent' | 'direct' | 'pixeldrain' | 'itch' | 'mega' | 'mediafire' | 'browser';

export interface GameSource {
  id: number;
  kind: GameSourceKind;
  label: string;
  magnet_uri: string;
  url: string;
  size: string;
  sort_order: number;
  /** описание источника от администратора */
  description?: string;
  extras?: GameSourceExtra[] | null;
  /** откуда импортирован источник (страница трекера, раздача на ней) и версия — utils/sourceVersions.ts */
  origin_url?: string;
  origin_key?: string;
  origin_title?: string;
  origin_version?: string;
  /** когда эта версия раздачи появилась в каталоге */
  released_at?: string | null;
}

/** Дополнительный файл источника (русификатор, патч, DLC) */
export interface GameSourceExtra {
  /** как скачивать — как у источника (torrent, direct, mega…); пусто — открыть ссылку в браузере */
  kind?: string;
  title: string;
  description: string;
  url: string;
  image_url: string;
}

export interface GameStoreLink {
  id: number;
  store: 'steam' | 'itch' | 'gamejolt' | string;
  url: string;
  sort_order: number;
}

/** Актуальная версия игры со страницы itch.io (бэкенд проверяет раз в несколько часов) */
export interface GameItchSync {
  url: string;
  version: string;
  version_file: string;
  version_seen_at: string | null;
  page_updated_at: string | null;
  synced_at: string;
}

export interface Game {
  ID: number;
  title: string;
  developer: string;
  publisher: string;
  release_date: string;
  description: string;
  about_game: string;
  banner_url: string;
  header_image: string;
  age_rating: string;
  magnet_uri: string;
  is_adult: boolean;
  media: GameMedia[];
  requirements: Requirement[];
  languages: GameLanguage[];
  sources: GameSource[];
  store_links: GameStoreLink[];
  tags: Tag[];
  features: string;
  itch_sync?: GameItchSync;
}

export interface TorrentFile {
  name: string;
  size: number;
  path: string;
}

export interface Download {
  /** Прямая загрузка: связь потеряна, ждём и продолжим сами */
  waiting?: boolean;
  /** торрент: качать пока не у кого */
  searching?: boolean;
  searchingLong?: boolean;
  id: string;
  gameId: number;
  gameTitle: string;
  magnetURI: string;
  progress: number;
  downloadSpeed: number;
  uploadSpeed: number;
  downloaded: number;
  totalSize: number;
  numPeers: number;
  status: string;
  path: string;
  files: TorrentFile[];
  addedAt: number;
  /** секунд до конца загрузки по текущей скорости */
  eta?: number;
  error?: string;
}

export interface InstalledGame {
  id: string;
  name: string;
  installPath: string;
  exePath: string | null;
  kind: string;
  installedAt: number;
  /** тихая установка поставила версию для Steam без кряка (игра откроет магазин Steam) */
  crackMissing?: boolean;
  /** в раздаче несколько кряков — игрок выбирает, какой поставить */
  crackOptions?: { id: string; label: string; path: string; kind: 'dir' | 'archive' }[];
  /** кряк, поставленный лаунчером из раздачи */
  crackApplied?: string;
}

export interface InstallProgress {
  gameId: string;
  /** id игры в каталоге (если известен) */
  catalogId?: number;
  phase: string;
  percent: number;
  /** установка setup.exe без мастера */
  silent?: boolean;
  /** сколько уже записано в папку игры при тихой установке */
  bytes?: number;
  /** ждёт в очереди: установки идут по одной (распаковщики репаков занимают гигабайты памяти) */
  queued?: boolean;
}

export type SortKey = 'relevance' | 'title-asc' | 'title-desc' | 'date-new' | 'date-old' | 'added-new' | 'added-old';
