import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { Enrollment } from '../enrollment/enrollment.entity';
import { Post } from '../post/post.entity';
import { Project } from '../project/project.entity';
import { SerializationModule } from '../utils/serialization/serialization.module';
import { CommentController } from './comment.controller';
import { Comment } from './comment.entity';
import { CommentService } from './comment.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Comment, Post, Project, Enrollment]),
    SerializationModule,
    AuthModule,
  ],
  controllers: [CommentController],
  providers: [CommentService],
})
export class CommentModule {}
