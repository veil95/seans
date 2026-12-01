import { Controller, Get } from '@nestjs/common';
import { FilmsService } from './films.service';

@Controller('films')
export class FilmsController {
  constructor(private readonly filmCatalog: FilmsService) {}

  @Get()
  films() {
    return this.filmCatalog.list();
  }

  @Get('sources')
  filmSources() {
    return this.filmCatalog.sources();
  }
}
