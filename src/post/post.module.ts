import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { Enrollment } from '../enrollment/enrollment.entity';
import { Project } from '../project/project.entity';
import { SerializationModule } from '../utils/serialization/serialization.module';
import { Post } from './post.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([Post, Project, Enrollment]),
    SerializationModule,
    AuthModule,
  ],
})
export class PostModule {}
