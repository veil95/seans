import { safe } from './html.js';

export function filmPoster(film, thumbnail = false) {
  const hue = [...film.id].reduce((value, character) => (value * 31 + character.charCodeAt(0)) % 360, 0);
  const image = film.poster ? `
    <img src="${safe(film.poster.url)}" alt="" ${thumbnail ? 'loading="lazy"' : ''} draggable="false" referrerpolicy="no-referrer">
  ` : '';
  return `
    <span class="film-poster ${thumbnail ? 'film-poster--small' : ''}" style="--poster-hue:${hue}" aria-hidden="true">
      <span class="poster-title">${safe(thumbnail ? film.title.slice(0, 1) : film.title)}</span>
      ${thumbnail ? '' : '<span class="poster-year">' + film.year + '</span>'}
      ${image}
    </span>
  `;
}

export function filmCard(film, swipeable = false) {
  const metadata = film.originalTitle === film.title ? film.year : safe(film.originalTitle) + ' · ' + film.year;
  const credit = film.poster?.creditUrl ? `
    <a class="poster-credit" href="${safe(film.poster.creditUrl)}" target="_blank" rel="noreferrer">
      ${safe(film.poster.credit)}
    </a>
  ` : '';
  return `
    <article class="vote-card${swipeable ? ' swipe-card' : ''}" ${swipeable ? 'data-swipe-film' : ''}>
      ${filmPoster(film)}
      <div class="film-details">
        <h2>${safe(film.title)}</h2>
        <p class="muted">${metadata}</p>
        <ul class="tag-list" aria-label="Жанры и темы">
          ${[...film.genres, ...film.tags].map((tag) => '<li>' + safe(tag) + '</li>').join('')}
        </ul>
        ${credit}
      </div>
      ${swipeable ? '<span class="swipe-label swipe-like" aria-hidden="true">Смотрел бы</span><span class="swipe-label swipe-skip" aria-hidden="true">Пропущу</span>' : ''}
    </article>
  `;
}
