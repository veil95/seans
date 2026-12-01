import { Film } from './catalog';

interface TmdbFilm {
  id: number;
  title: string;
  original_title: string;
  release_date: string;
  genre_ids: number[];
  poster_path: string | null;
}

interface TmdbConfiguration {
  images: {
    secure_base_url: string;
    poster_sizes: string[];
  };
}

const genresById = new Map([
  [28, 'Боевик'], [12, 'Приключения'], [16, 'Анимация'], [35, 'Комедия'],
  [80, 'Криминал'], [99, 'Документальный'], [18, 'Драма'], [10751, 'Семейный'],
  [14, 'Фэнтези'], [36, 'Исторический'], [27, 'Ужасы'], [10402, 'Музыкальный'],
  [9648, 'Детектив'], [10749, 'Мелодрама'], [878, 'Фантастика'], [53, 'Триллер'],
  [10752, 'Военный'], [37, 'Вестерн'],
]);

export async function loadTmdbFilms(token: string): Promise<Film[]> {
  const signal = AbortSignal.timeout(8000);

  async function get<T>(path: string, params?: URLSearchParams): Promise<T> {
    const url = new URL(path, 'https://api.themoviedb.org/3/');
    if (params) url.search = params.toString();
    const response = await fetch(url, {
      headers: { Accept: 'application/json', Authorization: 'Bearer ' + token },
      signal,
    });
    if (!response.ok) throw new Error('TMDB HTTP ' + response.status);
    return response.json() as Promise<T>;
  }

  const groups: Record<string, string>[] = [
    { sort_by: 'popularity.desc', 'vote_count.gte': '80' },
    { sort_by: 'vote_count.desc', 'vote_count.gte': '500' },
    { sort_by: 'vote_count.desc', 'vote_count.gte': '25', with_original_language: 'ru' },
  ];
  const parameters = groups.flatMap((group) => Array.from({ length: 6 }, (_, index) =>
    new URLSearchParams({
      language: 'ru-RU', include_adult: 'false', include_video: 'false', page: String(index + 1),
      ...group,
    }),
  ));

  const [configuration, ...pages] = await Promise.allSettled([
    get<TmdbConfiguration>('configuration'),
    ...parameters.map((params) => get<{ results: TmdbFilm[] }>('discover/movie', params)),
  ] as const);

  const images = configuration.status === 'fulfilled' ? configuration.value.images : undefined;
  const imageSize = ['w500', 'w342', 'w185'].find((size) => images?.poster_sizes?.includes(size));
  const imageBase = images?.secure_base_url?.startsWith('https://image.tmdb.org/')
    ? images.secure_base_url
    : undefined;

  const loaded = new Map<number, Film>();
  for (const page of pages) {
    if (page.status !== 'fulfilled' || !Array.isArray(page.value.results)) continue;
    for (const item of page.value.results) {
      const year = Number(item.release_date?.slice(0, 4));
      const genres = (item.genre_ids ?? []).flatMap((id) => genresById.get(id) ?? []);
      if (!Number.isInteger(item.id) || !item.title || !year || !genres.length) continue;

      const film: Film = {
        id: 'tmdb-' + item.id,
        title: item.title,
        originalTitle: item.original_title || item.title,
        year,
        genres,
        tags: [],
      };
      if (imageBase && imageSize && item.poster_path && /^\/[a-z0-9]+\.(jpg|png|webp)$/i.test(item.poster_path)) {
        film.poster = { url: imageBase + imageSize + item.poster_path };
      }
      loaded.set(item.id, film);
    }
  }

  if (!loaded.size) throw new Error('TMDB did not return a usable film page');
  return [...loaded.values()];
}
