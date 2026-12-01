import { Exclude, Expose } from 'class-transformer';
import { ExposeType } from '../../utils/decorators/expose-type.decorator';

@Exclude()
export class CommentAuthorDto {
  @Expose()
  id: number;
  @Expose()
  firstName: string;
  @Expose()
  lastName: string;
}

@Exclude()
export class CommentShowDto {
  @Expose()
  id: number;
  @Expose()
  body: string;
  @ExposeType(Date)
  creationDate: Date;
  @ExposeType(CommentAuthorDto)
  author: CommentAuthorDto;
}

@Exclude()
export class CommentsResult {
  @ExposeType(CommentShowDto)
  comments: CommentShowDto[];
}
