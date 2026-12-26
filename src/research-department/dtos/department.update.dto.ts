import { Exclude, Expose } from 'class-transformer';
import {
  IsOptional,
  IsUrl,
  IsString,
  IsNotEmpty,
  MaxLength,
} from 'class-validator';

@Exclude()
export class ResearchDepartmentUpdateDto {
  @Expose()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name?: string;
  @Expose()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  abbreviation?: string;
  @Expose()
  @IsUrl()
  @IsOptional()
  web?: string;
}
