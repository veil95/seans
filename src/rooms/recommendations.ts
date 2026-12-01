import { Film } from '../films/catalog';

function similarity(candidate: Film, favorite: Film): number {
  const genres = candidate.genres.filter((genre) => favorite.genres.includes(genre)).length;
  const tags = candidate.tags.filter((tag) => favorite.tags.includes(tag)).length;
  return genres * 2 + tags;
}

export function recommendFilms(catalog: readonly Film[], favoritesByPlayer: Film[][]): Film[] {
  const excluded = new Set(favoritesByPlayer.flat().map((film) => film.id));

  return catalog
    .filter((film) => !excluded.has(film.id))
    .map((film) => {
      const scores = favoritesByPlayer.map((favorites) =>
        Math.max(...favorites.map((favorite) => similarity(film, favorite))),
      );

      return {
        film,
        minimum: Math.min(...scores),
        total: scores.reduce((sum, score) => sum + score, 0),
      };
    })
    .sort((a, b) =>
      b.minimum - a.minimum || b.total - a.total || a.film.title.localeCompare(b.film.title, 'ru'),
    )
    .slice(0, 8)
    .map(({ film }) => film);
}
