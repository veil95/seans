import { Module } from '@nestjs/common';
import { FilmsModule } from '../films/films.module';
import { RoomsController } from './rooms.controller';
import { RoomsService } from './rooms.service';

@Module({
  imports: [FilmsModule],
  controllers: [RoomsController],
  providers: [RoomsService],
})
export class RoomsModule {}
