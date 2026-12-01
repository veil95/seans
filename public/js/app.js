import { filmCard, filmPoster } from './film-card.js';
import { safe } from './html.js';
import { bindSwipe } from './swipe.js';

const $ = (selector) => document.querySelector(selector);
const landing = $('#landing');
const roomView = $('#room-view');
const content = $('#room-content');
const sidebar = $('#room-sidebar');
const nameInput = $('#player-name');
const codeInput = $('#room-code');
const entrySubmit = $('#entry-submit');
const entryError = $('#entry-error');
const roomError = $('#room-error');
const connection = $('#connection');

const phaseText = {
  favorites: ['Любимые фильмы', 'Каждый добавляет от одного до четырёх фильмов. Выбор виден только тебе.'],
  voting: ['Голосуем вслепую', 'Оцени фильмы из общей подборки. Сеанс покажет фильм, когда все проголосуют за него.'],
  matched: ['Фильм найден', 'Вся компания согласна. Можно начинать сеанс.'],
  finished: ['Голоса разошлись', 'В этой подборке ни один фильм не получил согласия всей компании.'],
};

let mode = 'create';
let session = null;
let room = null;
let catalog = [];
let catalogLoaded = false;
let catalogFailed = false;
let draft = new Set();
let busy = false;
let polling = false;
const filmPageSize = 50;
let filmLimit = filmPageSize;

function feedback(node, message = '') {
  if (!node) return;
  node.textContent = message;
  node.hidden = !message;
}

async function request(path, { method = 'GET', data, token } = {}) {
  const headers = {};
  if (data !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers['X-Player-Token'] = token;

  const response = await fetch('/api' + path, {
    method,
    headers,
    body: data === undefined ? undefined : JSON.stringify(data),
    cache: 'no-store',
  });

  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    const error = new Error(body.message || 'Запрос не удался. Попробуй ещё раз.');
    error.status = response.status;
    throw error;
  }
  return response.json();
}

function setMode(next) {
  mode = next;
  const joining = mode === 'join';
  $('#code-field').hidden = !joining;
  codeInput.required = joining;
  entrySubmit.textContent = joining ? 'Войти в комнату' : 'Создать комнату';
  for (const button of document.querySelectorAll('[data-mode]')) {
    button.setAttribute('aria-pressed', button.dataset.mode === mode);
  }
  feedback(entryError);
}

document.querySelector('.switch').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-mode]');
  if (button && !busy) setMode(button.dataset.mode);
});

$('#entry-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (busy) return;
  const name = nameInput.value.trim();
  const code = codeInput.value.trim().toUpperCase();
  if (!name) {
    feedback(entryError, 'Введи своё имя.');
    nameInput.focus();
    return;
  }
  if (mode === 'join' && !/^[A-Z2-9]{6}$/.test(code)) {
    feedback(entryError, 'Введи код из шести латинских букв или цифр.');
    codeInput.focus();
    return;
  }

  busy = true;
  entrySubmit.disabled = true;
  feedback(entryError);
  try {
    const path = mode === 'join' ? '/rooms/' + code + '/join' : '/rooms';
    const result = await request(path, { method: 'POST', data: { name } });
    enterRoom(result.room, result.token);
  } catch (error) {
    feedback(entryError, error.status ? error.message : 'Сервер недоступен. Попробуй ещё раз.');
  } finally {
    busy = false;
    entrySubmit.disabled = false;
  }
});

function enterRoom(state, token) {
  session = { code: state.code, token };
  sessionStorage.setItem('seans:' + session.code, token);
  codeInput.value = state.code;
  history.replaceState(null, '', '/?room=' + session.code);
  landing.hidden = true;
  roomView.hidden = false;
  applyState(state);
  $('#room-title').focus();
  if (!catalogLoaded) void loadCatalog();
}

function applyState(next) {
  if (room && next.revision <= room.revision) return;
  const phaseChanged = room?.phase !== next.phase;
  const ownFavoritesChanged = room?.you.favoriteIds.join() !== next.you.favoriteIds.join();
  const ownVotesChanged = room?.you.votedIds.join() !== next.you.votedIds.join();
  const playersChanged = JSON.stringify(room?.players) !== JSON.stringify(next.players);

  room = next;
  if (phaseChanged || ownFavoritesChanged) draft = new Set(room.you.favoriteIds);
  if (phaseChanged) {
    $('#code-display').textContent = room.code;
    $('#room-title').textContent = phaseText[room.phase][0];
    $('#room-description').textContent = phaseText[room.phase][1];
    feedback(roomError);
  }
  if (phaseChanged || ownFavoritesChanged || ownVotesChanged) renderContent();
  if (phaseChanged || playersChanged) renderSidebar();
  if (phaseChanged && room.phase !== 'favorites') $('#room-title').focus();
}

async function loadCatalog() {
  catalogFailed = false;
  if (room?.phase === 'favorites') renderContent();
  try {
    catalog = await request('/films');
    catalogLoaded = true;
    if (room?.phase === 'favorites') renderContent();
  } catch {
    catalogFailed = true;
    if (room?.phase === 'favorites') renderContent();
  }
}

function renderSidebar() {
  const picking = room.phase === 'favorites';
  const ready = room.players.filter((player) => player.ready).length;
  const canStart = room.players.length >= 2 && ready === room.players.length;
  const people = room.players.map((player) => {
    const label = safe(player.name) + (player.id === room.you.id ? ' (ты)' : '');
    const status = picking ? (player.ready ? 'Готов' : 'Выбирает') : '';
    return '<li><strong class="player-name">' + label + '</strong>' +
      '<span class="' + (player.ready ? 'ready' : 'muted') + '">' + status + '</span></li>';
  }).join('');

  const hostControls = room.you.host && picking ? `
    <button type="button" data-action="start" class="button primary full" ${canStart ? '' : 'disabled'}>
      Начать голосование
    </button>
    <p class="muted invite-note">Можно начать, когда в комнате от двух человек и все готовы.</p>
  ` : '';

  sidebar.innerHTML = `
    <h2>Участники · ${room.players.length}/8</h2>
    <ul class="players">${people}</ul>
    ${hostControls}
    ${picking ? `
      <div class="invite">
        <label>Код для друзей<input id="invite-code" value="${safe(room.code)}" readonly></label>
        <button type="button" data-action="copy" class="button full">Скопировать приглашение</button>
        <p id="copy-feedback" class="copy-feedback" role="status" hidden></p>
      </div>
    ` : ''}
  `;
}

function renderContent() {
  if (room.phase === 'favorites') {
    if (!catalogLoaded) {
      content.innerHTML = `
        <p class="muted" role="status">${catalogFailed ? 'Не удалось открыть каталог.' : 'Открываем каталог…'}</p>
        <button type="button" data-action="retry" class="button" ${catalogFailed ? '' : 'hidden'}>Повторить</button>
      `;
      return;
    }

    content.innerHTML = `
      <h2>Выбери фильмы</h2>
      <label>Поиск по названию
        <input type="search" id="film-search" placeholder="Например, Интерстеллар" autocomplete="off">
      </label>
      <div class="selection" id="selection"></div>
      <p class="catalog-count muted" id="catalog-count"></p>
      <div class="films" id="film-list" aria-label="Каталог фильмов"></div>
      <button type="button" data-action="save" id="save-favorites" class="button primary full"></button>
    `;
    filmLimit = filmPageSize;
    $('#film-search').addEventListener('input', () => {
      filmLimit = filmPageSize;
      $('#film-list').scrollTop = 0;
      renderFilmList();
    });
    renderSelection();
    return;
  }

  if (room.phase === 'voting') {
    const candidate = room.candidates.find((film) => !room.you.votedIds.includes(film.id));
    if (!candidate) {
      content.innerHTML = `
        <div class="waiting">
          <h2>Твои голоса приняты</h2>
          <p class="muted">Осталось дождаться остальных. Результат появится здесь автоматически.</p>
        </div>
      `;
      return;
    }

    content.innerHTML = `
      <p class="eyebrow">Карточка ${room.you.votedIds.length + 1} из ${room.candidates.length}</p>
      <div class="swipe-stage">${filmCard(candidate, true)}</div>
      <p class="swipe-hint muted">Смахни вправо, если хочешь посмотреть, или влево, чтобы пропустить.</p>
      <div class="vote-actions">
        <button type="button" class="button" data-action="vote" data-id="${safe(candidate.id)}" data-like="false">Пропущу</button>
        <button type="button" class="button primary" data-action="vote" data-id="${safe(candidate.id)}" data-like="true">Смотрел бы</button>
      </div>
    `;
    bindSwipe(content.querySelector('[data-swipe-film]'), {
      canStart: () => !busy,
      onVote: (like) => castVote(candidate.id, like),
    });
    return;
  }

  const result = room.match ? filmCard(room.match) : '<h2>Можно попробовать ещё раз</h2>';
  const next = room.you.host
    ? '<button type="button" data-action="restart" class="button">Начать новый раунд</button>'
    : '<p class="muted">Создатель комнаты может начать новый раунд.</p>';
  content.innerHTML = result + next;
}

function normalize(value) {
  return value.toLowerCase().replaceAll('ё', 'е').replace(/[’']/g, '').trim();
}

function renderFilmList() {
  const query = normalize($('#film-search').value);
  const results = catalog.filter((film) =>
    normalize(film.title + ' ' + film.originalTitle + ' ' + film.year).includes(query),
  );
  const list = $('#film-list');
  $('#catalog-count').textContent = query ? 'Найдено · ' + results.length : 'В каталоге · ' + catalog.length;
  const more = results.length > filmLimit
    ? '<button type="button" class="button" data-action="more">Показать ещё</button>'
    : '';
  list.innerHTML = results.length ? results.slice(0, filmLimit).map((film) => `
    <button type="button" class="film-option" data-action="pick" data-id="${safe(film.id)}"
      aria-pressed="${draft.has(film.id)}">
      ${filmPoster(film, true)}
      <span class="film-option-name">${safe(film.title)}<small>${film.year} · ${safe(film.genres.join(', '))}</small></span>
      <span class="film-option-indicator" aria-hidden="true">${draft.has(film.id) ? '✓' : '+'}</span>
    </button>
  `).join('') + more : '<p class="muted">По этому запросу ничего не найдено.</p>';
}

function renderSelection() {
  const chips = [...draft].map((id) => {
    const film = catalog.find((item) => item.id === id);
    return '<button type="button" class="chip" data-action="remove" data-id="' + safe(id) + '"' +
      ' aria-label="Убрать ' + safe(film.title) + '">' + safe(film.title) + ' ×</button>';
  }).join('');
  $('#selection').innerHTML = '<span class="muted" role="status">Выбрано ' + draft.size + ' из 4</span>' + chips;

  const saved = draft.size === room.you.favoriteIds.length && room.you.favoriteIds.every((id) => draft.has(id));
  const save = $('#save-favorites');
  save.disabled = draft.size === 0 || saved;
  save.textContent = saved && draft.size ? 'Фильмы сохранены' : 'Сохранить фильмы';
  const list = $('#film-list');
  const position = list.scrollTop;
  renderFilmList();
  list.scrollTop = position;
}

async function roomAction(action, data) {
  if (busy || !session) return;
  busy = true;
  feedback(roomError);
  roomView.setAttribute('aria-busy', 'true');
  try {
    const state = await request('/rooms/' + session.code + '/' + action, {
      method: 'POST', data, token: session.token,
    });
    applyState(state);
  } catch (error) {
    feedback(roomError, error.status ? error.message : 'Сервер недоступен. Попробуй ещё раз.');
  } finally {
    busy = false;
    roomView.removeAttribute('aria-busy');
  }
}

async function copyInvite() {
  const invite = new URL('/?room=' + room.code, location.origin);
  try {
    await navigator.clipboard.writeText(invite.href);
    feedback($('#copy-feedback'), 'Ссылка скопирована.');
  } catch {
    $('#invite-code')?.select();
    feedback($('#copy-feedback'), 'Скопируй код из поля выше.');
  }
}

function castVote(id, like) {
  void roomAction('votes', { filmId: id, like });
}

roomView.addEventListener('error', (event) => {
  if (event.target.matches('.film-poster img')) event.target.hidden = true;
}, true);

roomView.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-action]');
  if (!button || busy) return;
  const { action, id, like } = button.dataset;

  switch (action) {
    case 'pick':
    case 'remove': {
      if (draft.has(id)) draft.delete(id);
      else if (draft.size < 4) draft.add(id);
      else {
        feedback(roomError, 'Можно выбрать до четырёх фильмов.');
        return;
      }
      feedback(roomError);
      renderSelection();
      const updated = action === 'pick' && $('#film-list').querySelector('[data-id="' + CSS.escape(id) + '"]');
      (updated || $('#film-search')).focus();
      break;
    }
    case 'save':
      void roomAction('favorites', { filmIds: [...draft] });
      break;
    case 'vote':
      castVote(id, like === 'true');
      break;
    case 'more': {
      const list = $('#film-list');
      const firstNew = filmLimit;
      const position = list.scrollTop;
      filmLimit += filmPageSize;
      renderFilmList();
      list.scrollTop = position;
      list.querySelectorAll('.film-option')[firstNew]?.focus({ preventScroll: true });
      break;
    }
    case 'start':
    case 'restart':
      void roomAction(action);
      break;
    case 'copy':
      void copyInvite();
      break;
    case 'retry':
      void loadCatalog();
      break;
  }
});

async function pollRoom() {
  if (!session || polling || busy) return;
  polling = true;
  try {
    const next = await request('/rooms/' + session.code, { token: session.token });
    connection.hidden = true;
    applyState(next);
  } catch (error) {
    if (error.status === 404 || error.status === 401) {
      sessionStorage.removeItem('seans:' + session.code);
      session = null;
      room = null;
      roomView.hidden = true;
      landing.hidden = false;
      setMode('join');
      feedback(entryError, error.message);
    } else {
      connection.hidden = false;
    }
  } finally {
    polling = false;
  }
}

async function restore() {
  const invite = new URL(location.href).searchParams.get('room')?.trim().toUpperCase();
  if (!invite || !/^[A-Z2-9]{6}$/.test(invite)) return;
  setMode('join');
  codeInput.value = invite;
  const token = sessionStorage.getItem('seans:' + invite);
  if (!token) return;

  entrySubmit.disabled = true;
  try {
    enterRoom(await request('/rooms/' + invite, { token }), token);
  } catch (error) {
    if (error.status === 404 || error.status === 401) sessionStorage.removeItem('seans:' + invite);
    feedback(entryError, error.status ? error.message : 'Сервер недоступен. Обнови страницу.');
  } finally {
    entrySubmit.disabled = false;
  }
}

void restore();
void request('/films/sources').then(({ wikidata, tmdb }) => {
  $('#wikidata-credit').hidden = !wikidata;
  $('#tmdb-credit').hidden = !tmdb;
  $('#film-sources').hidden = !wikidata && !tmdb;
}).catch(() => {});
setInterval(pollRoom, 2000);
