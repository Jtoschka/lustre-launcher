// Сводка для страницы профиля (сервер: controllers/profile_summary.go): что игрок делает сейчас,
// любимая и недавние игры, карта активности по дням и «ДНК» — доли жанров по наигранному времени.
import { useEffect, useState } from 'react';
import api from './index';

export type SummaryGame = {
  game_id: number;
  title: string;
  cover: string;
  playtime_ms: number;
  last_played_at?: string;
  achievements_unlocked?: number;
  achievements_total?: number;
  favorite?: boolean;
};

export type ProfileSummary = {
  hidden?: boolean;
  now_playing?: { title: string; game_id?: number; cover?: string };
  favorite?: SummaryGame;
  recent?: SummaryGame[];
  /** топ недели: игры с наибольшим временем за последние 7 дней */
  week_top?: SummaryGame[];
  /** days — мс за сутки с понедельника start, 16 недель; -1 — день ещё не наступил */
  heatmap?: { start: string; days: number[]; best_ms: number; streak: number };
  dna?: { name: string; pct: number }[];
};

export function useProfileSummary(username?: string): ProfileSummary | null {
  const [data, setData] = useState<ProfileSummary | null>(null);
  useEffect(() => {
    if (!username) return;
    let alive = true;
    setData(null);
    api.get<ProfileSummary>(`/profile-summary/${encodeURIComponent(username)}`)
      .then((r) => { if (alive) setData(r.data); })
      .catch(() => { if (alive) setData({}); });
    return () => { alive = false; };
  }, [username]);
  return data;
}
