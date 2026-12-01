import {
  Exclude,
  Expose,
  Transform,
  TransformFnParams,
} from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export const postBodyMaxLength = 5000;

@Exclude()
export class PostCreateDto {
  // Plain text: trimmed at both ends, inner line breaks kept as written
  @Expose()
  @Transform((params: TransformFnParams) =>
    typeof params.value === 'string' ? params.value.trim() : params.value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(postBodyMaxLength)
  body: string;
}
