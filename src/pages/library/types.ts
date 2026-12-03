import type { GameItchSync } from '../market/types';

export interface LibraryEntry {
  id: number;
  game_id: number;
  favorite: boolean;
  created_at: string;
  playtime_ms?: number;
  last_played_at?: string;
  game: {
    ID: number;
    title: string;
    header_image: string;
    banner_url: string;
    age_rating: string;
    developer: string;
    tags: { id: number; name: string }[];
  };
}

export interface SidebarLibraryEntry {
  id: number;
  game_id: number;
  favorite: boolean;
  game: {
    ID: number;
    title: string;
    header_image: string;
  };
}

export interface InstalledGame {
  id: string;
  name: string;
  installPath: string;
  exePath: string | null;
  kind: string;
  installedAt: number;
  lastPlayedAt?: number;
  playtimeMs?: number;
  /** id игры в каталоге — сохраняется при установке через лаунчер */
  catalogId?: number;
  /** тихая установка поставила версию для Steam без кряка (игра откроет магазин Steam) */
  crackMissing?: boolean;
  /** в раздаче несколько кряков — игрок выбирает, какой поставить */
  crackOptions?: { id: string; label: string; path: string; kind: 'dir' | 'archive' }[];
  /** кряк, поставленный лаунчером из раздачи */
  crackApplied?: string;
  /** в раздаче нашлись дополнения (DLC, патчи…) и инструкции — их можно открыть со страницы игры */
  extras?: { items?: string[] };
}

export interface Tag { id: number; name: string }

export type GameSourceKind = 'torrent' | 'direct' | 'pixeldrain' | 'itch' | 'mega' | 'mediafire' | 'browser';

export interface GameSource {
  id: number;
  kind: GameSourceKind;
  label: string;
  magnet_uri: string;
  url: string;
  size: string;
  sort_order: number;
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
  sources?: GameSource[];
  tags: Tag[];
  /** актуальная версия со страницы itch.io */
  itch_sync?: GameItchSync;
  /** AES-ключ паков Unreal из каталога — для перевода игр с зашифрованными паками */
  pak_aes_key?: string;
}
