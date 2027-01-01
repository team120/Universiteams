import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { LoggerModule } from 'nestjs-pino';
import { DatabaseModule } from '../database/database.module';
import { validateEnv } from '../utils/env.validation';
import { pinoHttpOptions } from '../utils/logger.options';
import { IngestProjectsUseCase } from './application/ingest-projects.use-case';
import { ProjectIngestionModule } from './project-ingestion.module';

// Runs the project ingestion once: `npm run ingest:projects`. See "Scraped projects" in README.md
@Module({
  imports: [
    ConfigModule.forRoot({ validate: validateEnv }),
    LoggerModule.forRoot({ pinoHttp: pinoHttpOptions() }),
    DatabaseModule,
    ProjectIngestionModule,
  ],
})
class ProjectIngestionCliModule {}

async function run() {
  const app = await NestFactory.createApplicationContext(
    ProjectIngestionCliModule,
  );
  try {
    const result = await app.get(IngestProjectsUseCase).execute();
    console.log(JSON.stringify(result));
  } finally {
    await app.close();
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
