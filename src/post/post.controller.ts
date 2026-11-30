import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { IsEmailVerifiedGuard } from '../auth/is-email-verified.guard';
import { RequestWithUser } from '../utils/request-with-user';
import { AppValidationPipe } from '../utils/validation.pipe';
import { PostCreateDto } from './dtos/post.create.dto';
import { PostFindDto } from './dtos/post.find.dto';
import { PostShowDto, PostsResult } from './dtos/post.show.dto';
import { PostService } from './post.service';

@ApiTags('posts')
@Controller('projects/:id/posts')
export class PostController {
  constructor(private postService: PostService) {}

  // Every project is public, so anyone reads its posts
  @Get()
  async get(
    @Param('id', ParseIntPipe) projectId: number,
    @Query(AppValidationPipe) findOptions: PostFindDto,
  ): Promise<PostsResult> {
    return this.postService.find(projectId, findOptions);
  }

  @UseGuards(...IsEmailVerifiedGuard)
  @ApiCookieAuth()
  @Post()
  async create(
    @Req() request: RequestWithUser,
    @Param('id', ParseIntPipe) projectId: number,
    @Body(AppValidationPipe) post: PostCreateDto,
  ): Promise<PostShowDto> {
    return this.postService.create(projectId, post, request.currentUser);
  }

  @UseGuards(...IsEmailVerifiedGuard)
  @ApiCookieAuth()
  @Delete(':postId')
  async delete(
    @Req() request: RequestWithUser,
    @Param('id', ParseIntPipe) projectId: number,
    @Param('postId', ParseIntPipe) postId: number,
  ) {
    await this.postService.delete(projectId, postId, request.currentUser);
  }
}
