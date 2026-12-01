import { Body, Controller, Get, Header, Headers, Param, Post } from '@nestjs/common';
import { RoomsService } from './rooms.service';

@Controller('rooms')
export class RoomsController {
  constructor(private readonly rooms: RoomsService) {}

  @Post()
  create(@Body() input?: { name?: unknown }) {
    return this.rooms.create(input?.name);
  }

  @Post(':code/join')
  join(@Param('code') code: string, @Body() input?: { name?: unknown }) {
    return this.rooms.join(code, input?.name);
  }

  @Get(':code')
  @Header('Cache-Control', 'no-store')
  state(@Param('code') code: string, @Headers('x-player-token') token?: string) {
    return this.rooms.state(code, token);
  }

  @Post(':code/favorites')
  favorites(
    @Param('code') code: string,
    @Headers('x-player-token') token: string | undefined,
    @Body() input?: { filmIds?: unknown },
  ) {
    return this.rooms.saveFavorites(code, token, input?.filmIds);
  }

  @Post(':code/votes')
  vote(
    @Param('code') code: string,
    @Headers('x-player-token') token: string | undefined,
    @Body() input?: { filmId?: unknown; like?: unknown },
  ) {
    return this.rooms.vote(code, token, input?.filmId, input?.like);
  }

  @Post(':code/start')
  start(@Param('code') code: string, @Headers('x-player-token') token?: string) {
    return this.rooms.start(code, token);
  }

  @Post(':code/restart')
  restart(@Param('code') code: string, @Headers('x-player-token') token?: string) {
    return this.rooms.restart(code, token);
  }
}
