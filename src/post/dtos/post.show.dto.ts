import { Exclude, Expose } from 'class-transformer';
import { ProjectRole } from '../../enrollment/enrollment.entity';
import { ExposeType } from '../../utils/decorators/expose-type.decorator';

@Exclude()
export class PostAuthorDto {
  @Expose()
  id: number;
  @Expose()
  firstName: string;
  @Expose()
  lastName: string;
  // null when the author is no longer a member of the project
  @Expose()
  projectRole: ProjectRole | null;
}

@Exclude()
export class PostShowDto {
  @Expose()
  id: number;
  @Expose()
  body: string;
  @ExposeType(Date)
  creationDate: Date;
  @ExposeType(PostAuthorDto)
  author: PostAuthorDto;
  // Comments come with #268; until then every post has none
  @Expose()
  commentCount: number;
}

@Exclude()
export class PostsResult {
  @ExposeType(PostShowDto)
  posts: PostShowDto[];
  @Expose()
  postCount: number;
}
