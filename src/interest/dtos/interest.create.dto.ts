import { Exclude, Expose } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

@Exclude()
export class InterestCreateDto {
  @Expose()
  @IsNotEmpty()
  @IsString()
  @MaxLength(100)
  name: string;
}
