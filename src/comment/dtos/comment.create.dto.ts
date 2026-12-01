import {
  Exclude,
  Expose,
  Transform,
  TransformFnParams,
} from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export const commentBodyMaxLength = 2000;

@Exclude()
export class CommentCreateDto {
  // Plain text: trimmed at both ends, inner line breaks kept as written
  @Expose()
  @Transform((params: TransformFnParams) =>
    typeof params.value === 'string' ? params.value.trim() : params.value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(commentBodyMaxLength)
  body: string;
}
