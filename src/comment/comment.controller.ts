import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { IsEmailVerifiedGuard } from '../auth/is-email-verified.guard';
import { RequestWithUser } from '../utils/request-with-user';
import { AppValidationPipe } from '../utils/validation.pipe';
import { CommentService } from './comment.service';
import { CommentCreateDto } from './dtos/comment.create.dto';
import { CommentShowDto, CommentsResult } from './dtos/comment.show.dto';

@ApiTags('comments')
@Controller('projects/:id/posts/:postId/comments')
export class CommentController {
  constructor(private commentService: CommentService) {}

  // Every project is public, so anyone reads its comments
  @Get()
  async get(
    @Param('id', ParseIntPipe) projectId: number,
    @Param('postId', ParseIntPipe) postId: number,
  ): Promise<CommentsResult> {
    return this.commentService.find(projectId, postId);
  }

  @UseGuards(...IsEmailVerifiedGuard)
  @ApiCookieAuth()
  @Post()
  async create(
    @Req() request: RequestWithUser,
    @Param('id', ParseIntPipe) projectId: number,
    @Param('postId', ParseIntPipe) postId: number,
    @Body(AppValidationPipe) comment: CommentCreateDto,
  ): Promise<CommentShowDto> {
    return this.commentService.create(
      projectId,
      postId,
      comment,
      request.currentUser,
    );
  }

  @UseGuards(...IsEmailVerifiedGuard)
  @ApiCookieAuth()
  @Delete(':commentId')
  async delete(
    @Req() request: RequestWithUser,
    @Param('id', ParseIntPipe) projectId: number,
    @Param('postId', ParseIntPipe) postId: number,
    @Param('commentId', ParseIntPipe) commentId: number,
  ) {
    await this.commentService.delete(
      projectId,
      postId,
      commentId,
      request.currentUser,
    );
  }
}
