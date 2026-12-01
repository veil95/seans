import { rename, rm, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

const endpoint = 'https://qlever.dev/api/wikidata';
const userAgent = 'SeansFilmCatalog/1.0 (educational film catalog)';
const prefixes = `
PREFIX wd: <http://www.wikidata.org/entity/>
PREFIX wdt: <http://www.wikidata.org/prop/direct/>
PREFIX wikibase: <http://wikiba.se/ontology#>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
`;

const genrePatterns = [
  ['Боевик', /\b(action|martial arts|swashbuckler)\b/i],
  ['Приключения', /\b(adventure|survival|disaster|swashbuckler)\b/i],
  ['Анимация', /\b(animat\w*|anime)\b/i],
  ['Комедия', /\b(comedy|slapstick|parody|satire)\b/i],
  ['Криминал', /\b(crime|gangster|heist|mafia)\b/i],
  ['Документальный', /\bdocumentary\b/i],
  ['Драма', /\b(drama|biographic\w*|biopic|coming.of.age)\b/i],
  ['Семейный', /\b(family|children.s)\b/i],
  ['Фэнтези', /\b(fantasy|fairy tale)\b/i],
  ['Исторический', /\b(historical|period piece|biographic\w*|biopic)\b/i],
  ['Ужасы', /\b(horror|slasher|zombie)\b/i],
  ['Музыкальный', /\b(music|musical)\b/i],
  ['Детектив', /\b(mystery|detective|whod\w+|police procedural)\b/i],
  ['Мелодрама', /\b(romance|romantic|melodrama)\b/i],
  ['Фантастика', /\b(science.fiction|sci.fi|space opera|superhero|cyberpunk)\b/i],
  ['Триллер', /\b(thriller|film noir|suspense)\b/i],
  ['Военный', /\b(war|military)\b/i],
  ['Вестерн', /\bwestern\b/i],
  ['Спортивный', /\bsports?\b/i],
];
const tagPatterns = [
  ['расследование', /mystery|detective|whod\w+|police procedural/i],
  ['чёрный юмор', /(?:black|dark) comedy/i],
  ['семья', /family/i], ['сатира', /satire|parody/i],
  ['друзья', /buddy/i], ['ограбление', /heist/i],
  ['музыка', /musical|music film/i], ['космос', /space opera|space film/i],
  ['выживание', /survival|post.apocalyptic/i], ['время', /time travel/i],
  ['романтика', /romance|romantic/i], ['взросление', /coming.of.age/i],
];

async function getJson(url, headers) {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(url, {
      headers: { 'User-Agent': userAgent, ...headers },
      signal: AbortSignal.timeout(25_000),
    });
    if (response.ok) return response.json();
    const retryAfter = response.headers.get('Retry-After');
    const wait = retryAfter === null ? 2 ** (attempt + 1) * 1000 : Number(retryAfter) * 1000;
    if (response.status !== 429 || attempt >= 2 || !Number.isFinite(wait) || wait > 20_000) {
      throw new Error(new URL(url).hostname + ' HTTP ' + response.status);
    }
    await response.body?.cancel();
    await delay(wait);
  }
}

async function sparql(query) {
  const url = new URL(endpoint);
  url.searchParams.set('query', prefixes + query);
  const payload = await getJson(url, { Accept: 'application/sparql-results+json' });
  if (!Array.isArray(payload.results?.bindings)) throw new Error('Не удалось прочитать ответ Wikidata.');
  return payload.results.bindings;
}

function batches(items, size) {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));
}

function readFilms(ids) {
  return sparql(`
    SELECT ?film ?ru ?en ?year ?genreLabel ?poster ?tmdb WHERE {
      {
        SELECT ?film (MIN(YEAR(?release)) AS ?year) WHERE {
          VALUES ?film { ${ids.map((id) => 'wd:' + id).join(' ')} }
          ?film wdt:P577 ?release .
          FILTER(YEAR(?release) >= 1920)
        }
        GROUP BY ?film
      }
      ?film rdfs:label ?ru, ?en .
      FILTER(LANG(?ru) = "ru" && LANG(?en) = "en")
      OPTIONAL {
        ?film wdt:P136 ?genre .
        ?genre rdfs:label ?genreLabel .
        FILTER(LANG(?genreLabel) = "en")
      }
      OPTIONAL { ?film wdt:P3383 ?poster . }
      OPTIONAL { ?film wdt:P4947 ?tmdb . }
    }
  `);
}

function posterName(value) {
  if (!value) return undefined;
  const url = new URL(value);
  const name = decodeURIComponent(url.pathname.split('/').at(-1)).replaceAll(' ', '_');
  if (url.hostname !== 'commons.wikimedia.org' || !/\.(jpe?g|png|webp)$/i.test(name)) return undefined;
  return 'File:' + name;
}

function plainText(html) {
  return (html ?? '').replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').trim();
}

async function readPosters(names) {
  const url = new URL('https://commons.wikimedia.org/w/api.php');
  url.search = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', titles: names.join('|'),
    prop: 'imageinfo', iiprop: 'url|extmetadata', iiurlwidth: '360',
    iiextmetadatafilter: 'LicenseShortName|Artist',
  }).toString();
  const payload = await getJson(url, { Accept: 'application/json' });
  const posters = new Map();
  for (const page of payload.query?.pages ?? []) {
    const info = page.imageinfo?.[0];
    const license = info?.extmetadata?.LicenseShortName?.value;
    if (!license || !/^(public domain|pdm|cc0|cc by)/i.test(license)) continue;
    const image = info.thumburl ?? info.url;
    if (!/^https:\/\/(upload|thumb)\.wikimedia\.org\//.test(image ?? '')) continue;
    if (!info.descriptionurl?.startsWith('https://commons.wikimedia.org/wiki/File:')) continue;
    const artist = plainText(info.extmetadata.Artist?.value).slice(0, 90);
    posters.set(page.title.replaceAll(' ', '_'), {
      url: image,
      creditUrl: info.descriptionurl,
      credit: [artist || 'Wikimedia Commons', license].join(' · '),
    });
  }
  return posters;
}

const seed = await sparql(`
  SELECT ?film ?links WHERE {
    ?film wdt:P31 wd:Q11424 ; wikibase:sitelinks ?links .
  }
  ORDER BY DESC(?links) ?film
  LIMIT 950
`);
const ids = seed.map(({ film }) => film.value.split('/').at(-1)).filter((id) => /^Q\d+$/.test(id));
const records = new Map();

for (const batch of batches(ids, 110)) {
  for (const row of await readFilms(batch)) {
    const wikidataId = row.film.value.split('/').at(-1);
    const record = records.get(wikidataId) ?? {
      id: /^\d+$/.test(row.tmdb?.value) ? 'tmdb-' + row.tmdb.value : 'wikidata-' + wikidataId,
      title: row.ru.value.replace(/\s*\(фильм[^)]*\)$/i, ''),
      originalTitle: row.en.value.replace(/\s*\((?:\d+ )?film[^)]*\)$/i, ''),
      year: Number(row.year.value),
      genres: new Set(),
      tags: new Set(),
      posters: new Set(),
    };
    const genre = row.genreLabel?.value ?? '';
    for (const [name, pattern] of genrePatterns) if (pattern.test(genre)) record.genres.add(name);
    for (const [name, pattern] of tagPatterns) if (pattern.test(genre)) record.tags.add(name);
    const name = posterName(row.poster?.value);
    if (name) record.posters.add(name);
    records.set(wikidataId, record);
  }
}

const entries = ids.map((id) => records.get(id)).filter((record) => record?.genres.size && Number.isInteger(record.year));
if (entries.length < 200) throw new Error('Импорт вернул только ' + entries.length + ' подходящих фильмов.');
const posterNames = [...new Set(entries.flatMap((record) => [...record.posters]))];
const posters = new Map();
for (const batch of batches(posterNames, 24)) {
  for (const [name, poster] of await readPosters(batch)) posters.set(name, poster);
}
if (posterNames.length && !posters.size) throw new Error('Импорт не смог проверить лицензии постеров на Wikimedia Commons.');
const movies = entries.map(({ genres, tags, posters: names, ...record }) => ({
  ...record,
  genres: [...genres],
  tags: [...tags],
  poster: [...names].map((name) => posters.get(name)).find(Boolean),
}));
const snapshot = movies.map((film) => '  ' + JSON.stringify(film)).join(',\n');
const destination = new URL('../data/wikidata-films.json', import.meta.url);
const temporary = new URL('.wikidata-' + process.pid + '.tmp', destination);
try {
  await writeFile(temporary, '[\n' + snapshot + '\n]\n');
  await rename(temporary, destination);
} finally {
  await rm(temporary, { force: true });
}
console.log(`Импортировано фильмов: ${movies.length}. Постеров: ${movies.filter(({ poster }) => poster).length}.`);
