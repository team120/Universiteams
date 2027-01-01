import { Module } from '@nestjs/common';
import {
  CURRENT_DATE_SERVICE,
  CurrentDateService,
} from '../utils/current-date';
import {
  INGESTION_OVERRIDES,
  IngestProjectsUseCase,
} from './application/ingest-projects.use-case';
import {
  PROJECT_SOURCES,
  ProjectSource,
  SCRAPED_PROJECT_REPOSITORY,
} from './application/ports';
import { overrides } from './domain/overrides';
import {
  PAGE_FETCHER,
  PoliteHttpFetcher,
} from './infrastructure/http/page-fetcher';
import {
  PDF_TEXT_READER,
  PdfJsTextReader,
} from './infrastructure/pdf/pdf-text-reader';
import { TypeOrmScrapedProjectRepository } from './infrastructure/persistence/typeorm-scraped-project.repository';
import { UtnFrsnSource } from './infrastructure/sources/utn/utn-frsn.source';
import { UtnRectoradoSource } from './infrastructure/sources/utn/utn-rectorado.source';

// Reads universities' public lists of projects and stores them as scraped projects.
// domain/ has the rules, with no framework or I/O; application/ the use case and its ports;
// infrastructure/ the adapters. To read another university, add a ProjectSource adapter under
// infrastructure/sources/ and list it in PROJECT_SOURCES
@Module({
  providers: [
    IngestProjectsUseCase,
    { provide: PAGE_FETCHER, useFactory: () => new PoliteHttpFetcher() },
    { provide: PDF_TEXT_READER, useClass: PdfJsTextReader },
    UtnRectoradoSource,
    UtnFrsnSource,
    {
      provide: PROJECT_SOURCES,
      // From the most general to the most specific, whose data wins
      useFactory: (...sources: ProjectSource[]) => sources,
      inject: [UtnRectoradoSource, UtnFrsnSource],
    },
    {
      provide: SCRAPED_PROJECT_REPOSITORY,
      useClass: TypeOrmScrapedProjectRepository,
    },
    {
      provide: CURRENT_DATE_SERVICE,
      useFactory: () => new CurrentDateService(),
    },
    { provide: INGESTION_OVERRIDES, useValue: overrides },
  ],
  exports: [IngestProjectsUseCase],
})
export class ProjectIngestionModule {}
