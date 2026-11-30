import { Exclude } from 'class-transformer';
import { IsNumber, IsOptional, Max, Min } from 'class-validator';
import { ExposeType } from '../../utils/decorators/expose-type.decorator';

export const defaultPostsLimit = 10;
export const maxPostsLimit = 50;

@Exclude()
export class PostFindDto {
  @IsOptional()
  @IsNumber()
  @Min(0)
  @ExposeType(Number)
  offset?: number;
  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(maxPostsLimit)
  @ExposeType(Number)
  limit?: number;
}
