import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Film, localFilms } from './catalog';
import { loadTmdbFilms } from './tmdb';

function titleKey(title: string, year: number): string {
  return year + ':' + title.toLowerCase().replaceAll('ё', 'е').replace(/[^\p{L}\p{N}]/gu, '');
}

@Injectable()
export class FilmsService implements OnModuleInit {
  private readonly films = new Map<string, Film>();
  private readonly idsByTitle = new Map<string, string>();
  private readonly logger = new Logger(FilmsService.name);
  private tmdbLoaded = false;

  async onModuleInit() {
    for (const film of localFilms) this.add(film);

    const snapshot = await readFile(resolve(__dirname, '../../data/wikidata-films.json'), 'utf8');
    for (const film of JSON.parse(snapshot) as Film[]) this.add(film);

    const token = process.env.TMDB_READ_ACCESS_TOKEN?.trim();
    if (!token) return;

    try {
      for (const film of await loadTmdbFilms(token)) this.add(film);
      this.tmdbLoaded = true;
    } catch {
      this.logger.warn('Каталог TMDB недоступен. Загружен встроенный каталог.');
    }
  }

  list(): Film[] {
    return [...this.films.values()];
  }

  get(id: string): Film | undefined {
    return this.films.get(id);
  }

  sources() {
    return { wikidata: true, tmdb: this.tmdbLoaded };
  }

  private add(film: Film) {
    const keys = [titleKey(film.title, film.year), titleKey(film.originalTitle, film.year)];
    const id = this.films.has(film.id)
      ? film.id
      : keys.map((key) => this.idsByTitle.get(key)).find((existing) => existing !== undefined) ?? film.id;
    const existing = this.films.get(id);
    this.films.set(id, { ...(existing ?? film), poster: film.poster ?? existing?.poster });
    for (const key of keys) this.idsByTitle.set(key, id);
  }
}
