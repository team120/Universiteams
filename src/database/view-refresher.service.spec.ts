import { ScheduleModule, SchedulerRegistry } from '@nestjs/schedule';
import { Test, TestingModule } from '@nestjs/testing';
import { getDataSourceToken } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { ViewRefresherService } from './view-refresher.service';

// Importing the service runs @nestjs/schedule's @Interval, which called util.isString in
// old versions. Node 24 removed it, so the API crashed on start. The e2e modules don't
// import DatabaseModule, so no other test loads this service.
describe('ViewRefresherService', () => {
  let module: TestingModule;

  beforeEach(async () => {
    module = await Test.createTestingModule({
      imports: [ScheduleModule.forRoot()],
      providers: [
        ViewRefresherService,
        { provide: getDataSourceToken(), useValue: { query: jest.fn() } },
        {
          provide: PinoLogger,
          useValue: {
            setContext: jest.fn(),
            info: jest.fn(),
            error: jest.fn(),
          },
        },
      ],
    }).compile();
    await module.init();
  });

  afterEach(async () => {
    await module.close();
  });

  it('should schedule the refresh of every materialized view', () => {
    expect(module.get(SchedulerRegistry).getIntervals().sort()).toEqual([
      'search-index-project-refresher',
      'search-index-user-refresher',
      'unique-words-refresher',
    ]);
  });
});
