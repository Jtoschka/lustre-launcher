// Лента новостей (/news): общая лента и подборка «для вас», плюс публикация для админки.
import api from './index';

/** Тег новости (общий словарь тегов каталога) */
export type NewsTag = { id: number; name: string; category?: string };

/** Новость; score и for_you сервер считает под текущего пользователя */
export type NewsItem = {
  id: number;
  title: string;
  content: string;
  category: string;
  image_url: string;
  link: string;
  tags?: NewsTag[];
  created_at: string;
  updated_at?: string;
  score: number;
  for_you: boolean;
  /** важная: при публикации все получили уведомление */
  important?: boolean;
  /** сколько разных пользователей открыли новость */
  views?: number;
};

export type NewNews = Pick<NewsItem, 'title' | 'content' | 'category'> & {
  image_url?: string;
  link?: string;
  tag_ids?: number[];
  /** оповестить всех: всплывашка в лаунчере, колокольчик, push на телефон */
  important?: boolean;
};

/** Новости; category — фильтр по разделу ('all' или пусто — все разделы) */
export async function getNews(category?: string): Promise<NewsItem[]> {
  const filter = category && category !== 'all' ? { category } : {};
  const { data } = await api.get<NewsItem[]>('/news/', { params: filter });
  return data;
}

/** Страница ленты: подгрузка при прокрутке, поиск и «для вас» считает сервер */
export type NewsPage = { items: NewsItem[]; total: number; has_more: boolean; for_you_count: number };

export async function getNewsPage(opts: { category?: string; q?: string; forYou?: boolean; offset?: number; limit?: number }): Promise<NewsPage> {
  const params: Record<string, string | number> = { limit: opts.limit ?? 12, offset: opts.offset ?? 0 };
  if (opts.category && opts.category !== 'all') params.category = opts.category;
  if (opts.q?.trim()) params.q = opts.q.trim();
  if (opts.forYou) params.for_you = 1;
  const { data } = await api.get<NewsPage>('/news/', { params });
  return { items: data?.items ?? [], total: data?.total ?? 0, has_more: !!data?.has_more, for_you_count: data?.for_you_count ?? 0 };
}

/** Одна новость по id (переход из уведомления), null — нет такой */
export async function getNewsItem(id: number): Promise<NewsItem | null> {
  try {
    const { data } = await api.get<NewsItem>(`/news/${id}`);
    return data ?? null;
  } catch {
    return null;
  }
}

/** Правка новости (админ); повторное оповещение не рассылается */
export async function updateNews(id: number, payload: NewNews): Promise<NewsItem> {
  const { data } = await api.put<NewsItem>(`/news/${id}`, payload);
  return data;
}

export async function createNews(payload: NewNews): Promise<NewsItem> {
  const { data } = await api.post<NewsItem>('/news', payload);
  return data;
}

/** Отметить, что новость открыта (один раз на пользователя); возвращает число просмотров */
export async function viewNews(id: number): Promise<number | null> {
  try {
    const { data } = await api.post<{ views: number }>(`/news/${id}/view`);
    return typeof data?.views === 'number' ? data.views : null;
  } catch {
    return null;
  }
}

export async function deleteNews(id: number): Promise<void> {
  await api.delete(`/news/${id}`);
}
