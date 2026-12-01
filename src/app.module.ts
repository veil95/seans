import { Module } from '@nestjs/common';
import { FilmsModule } from './films/films.module';
import { RoomsModule } from './rooms/rooms.module';

@Module({
  imports: [FilmsModule, RoomsModule],
})
export class AppModule {}
