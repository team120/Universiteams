import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { Comment } from '../comment/comment.entity';
import { Enrollment } from '../enrollment/enrollment.entity';
import { Project } from '../project/project.entity';
import { SerializationModule } from '../utils/serialization/serialization.module';
import { PostController } from './post.controller';
import { Post } from './post.entity';
import { PostService } from './post.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Post, Comment, Project, Enrollment]),
    SerializationModule,
    AuthModule,
  ],
  controllers: [PostController],
  providers: [PostService],
})
export class PostModule {}
