import { Module } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import { AppController } from './app.controller';
import { SerializationModule } from './utils/serialization/serialization.module';
import { ExceptionsModule } from './utils/exceptions/exceptions.module';
import { InstitutionModule } from './institution/institution.module';
import { InterestModule } from './interest/interest.module';
import { ProjectModule } from './project/project.module';
import { PostModule } from './post/post.module';
import { CommentModule } from './comment/comment.module';
import { UserModule } from './user/user.module';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { DatabaseModule } from './database/database.module';
import { ScheduleModule } from '@nestjs/schedule';
import { AuthModule } from './auth/auth.module';
import { EmailModule } from './email/email.module';
import { BullModule } from '@nestjs/bull';
import { FacilityModule } from './facility/facility.module';
import { ResearchDepartmentModule } from './research-department/department.module';
import { validateEnv } from './utils/env.validation';

@Module({
  imports: [
    ConfigModule.forRoot({ validate: validateEnv }),
    DatabaseModule,
    BullModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        redis: {
          host: configService.get('REDIS_HOST'),
          port: configService.get('REDIS_PORT'),
        },
      }),
    }),
    ScheduleModule.forRoot(),
    LoggerModule.forRoot({
      pinoHttp: {
        level: process.env.NODE_ENV === 'prod' ? 'info' : 'debug',
        formatters: {
          level: (level: string) => new Object({ level: level }),
        },
        transport:
          process.env.NODE_ENV !== 'prod'
            ? {
                target: 'pino-pretty',
                options: {
                  colorize: true,
                  levelFirst: true,
                  translateTime: 'mm/dd/yyyy h:MM:ss TT Z',
                },
              }
            : undefined,
      },
    }),
    SerializationModule,
    ExceptionsModule,
    InstitutionModule,
    InterestModule,
    ProjectModule,
    PostModule,
    CommentModule,
    UserModule,
    DatabaseModule,
    AuthModule,
    EmailModule,
    FacilityModule,
    ResearchDepartmentModule,
  ],
  controllers: [AppController],
})
export class AppModule {}
