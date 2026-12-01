import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { randomInt, randomUUID } from 'node:crypto';
import { Film } from '../films/catalog';
import { FilmsService } from '../films/films.service';
import { recommendFilms } from './recommendations';

type Phase = 'favorites' | 'voting' | 'matched' | 'finished';

interface Player {
  id: string;
  token: string;
  name: string;
  favorites: Film[];
  votes: Map<string, boolean>;
}

interface Room {
  code: string;
  players: Player[];
  candidates: Film[];
  phase: Phase;
  match: Film | null;
  revision: number;
}

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const maxPlayers = 8;
const maxFavorites = 4;

@Injectable()
export class RoomsService {
  private readonly rooms = new Map<string, Room>();

  constructor(private readonly films: FilmsService) {}

  create(name: unknown) {
    const player = this.newPlayer(name);
    let code: string;
    do {
      code = Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join('');
    } while (this.rooms.has(code));

    const room: Room = {
      code, players: [player], candidates: [], phase: 'favorites', match: null, revision: 0,
    };
    this.rooms.set(code, room);
    return { token: player.token, room: this.snapshot(room, player) };
  }

  join(code: string, name: unknown) {
    const room = this.getRoom(code);
    if (room.phase !== 'favorites') {
      throw new ConflictException('Раунд уже начался. Можно присоединиться в следующем раунде.');
    }
    if (room.players.length >= maxPlayers) {
      throw new ConflictException('Комната заполнена.');
    }

    const player = this.newPlayer(name);
    room.players.push(player);
    room.revision++;
    return { token: player.token, room: this.snapshot(room, player) };
  }

  state(code: string, token: string | undefined) {
    const [room, player] = this.getSession(code, token);
    return this.snapshot(room, player);
  }

  saveFavorites(code: string, token: string | undefined, input: unknown) {
    const [room, player] = this.getSession(code, token);
    if (room.phase !== 'favorites') {
      throw new ConflictException('Подборка уже готова.');
    }
    if (
      !Array.isArray(input) || input.length < 1 || input.length > maxFavorites ||
      !input.every((item): item is string => typeof item === 'string' && this.films.get(item) !== undefined) ||
      new Set(input).size !== input.length
    ) {
      throw new BadRequestException('Выбери от одного до четырёх разных фильмов из каталога.');
    }

    player.favorites = input.map((id) => this.films.get(id)!);
    room.revision++;
    return this.snapshot(room, player);
  }

  start(code: string, token: string | undefined) {
    const [room, player] = this.getSession(code, token);
    this.requireHost(room, player);
    if (room.phase !== 'favorites') {
      throw new ConflictException('Подборка уже готова.');
    }
    if (room.players.length < 2 || room.players.some((member) => member.favorites.length === 0)) {
      throw new ConflictException('Дождись, пока хотя бы два участника сохранят фильмы и будут готовы все.');
    }

    room.candidates = recommendFilms(this.films.list(), room.players.map((member) => member.favorites));
    room.phase = 'voting';
    room.revision++;
    return this.snapshot(room, player);
  }

  vote(code: string, token: string | undefined, id: unknown, like: unknown) {
    const [room, player] = this.getSession(code, token);
    if (room.phase !== 'voting') {
      throw new ConflictException('Голосование завершилось.');
    }
    const candidate = room.candidates.find((film) => film.id === id);
    if (!candidate || typeof like !== 'boolean') {
      throw new BadRequestException('Выбери ответ для фильма из подборки.');
    }
    if (player.votes.has(candidate.id)) {
      throw new ConflictException('Твой голос за этот фильм уже учтён.');
    }

    player.votes.set(candidate.id, like);
    if (room.players.every((member) => member.votes.get(candidate.id) === true)) {
      room.match = candidate;
      room.phase = 'matched';
    } else if (room.players.every((member) => member.votes.size === room.candidates.length)) {
      room.phase = 'finished';
    }
    room.revision++;
    return this.snapshot(room, player);
  }

  restart(code: string, token: string | undefined) {
    const [room, player] = this.getSession(code, token);
    this.requireHost(room, player);
    if (room.phase !== 'matched' && room.phase !== 'finished') {
      throw new ConflictException('Заверши текущий раунд.');
    }

    room.phase = 'favorites';
    room.match = null;
    room.candidates = [];
    for (const member of room.players) {
      member.favorites = [];
      member.votes.clear();
    }
    room.revision++;
    return this.snapshot(room, player);
  }

  private requireHost(room: Room, player: Player) {
    if (room.players[0] !== player) {
      throw new ForbiddenException('Это действие доступно создателю комнаты.');
    }
  }

  private newPlayer(input: unknown): Player {
    const name = typeof input === 'string' ? input.trim() : '';
    if (!name || name.length > 30) {
      throw new BadRequestException('Введи имя длиной от 1 до 30 символов.');
    }
    return { id: randomUUID(), token: randomUUID(), name, favorites: [], votes: new Map() };
  }

  private getRoom(code: string): Room {
    const room = this.rooms.get(code.trim().toUpperCase());
    if (!room) throw new NotFoundException('Комната не найдена. Проверь код или создай новую.');
    return room;
  }

  private getSession(code: string, token: string | undefined): [Room, Player] {
    const room = this.getRoom(code);
    const player = token && room.players.find((member) => member.token === token);
    if (!player) throw new UnauthorizedException('Войди в комнату заново.');
    return [room, player];
  }

  private snapshot(room: Room, player: Player) {
    return {
      code: room.code,
      phase: room.phase,
      revision: room.revision,
      players: room.players.map((member) => ({
        id: member.id,
        name: member.name,
        ready: member.favorites.length > 0,
      })),
      you: {
        id: player.id,
        host: room.players[0] === player,
        favoriteIds: player.favorites.map((film) => film.id),
        votedIds: [...player.votes.keys()],
      },
      candidates: room.candidates,
      match: room.match,
    };
  }
}
