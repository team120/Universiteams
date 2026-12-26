import { Exclude, Expose } from 'class-transformer';
import {
  IsOptional,
  IsNotEmpty,
  IsUrl,
  IsString,
  MaxLength,
} from 'class-validator';

@Exclude()
export class InstitutionCreateDto {
  @Expose()
  @IsNotEmpty()
  @IsString()
  @MaxLength(200)
  name: string;
  @Expose()
  @IsNotEmpty()
  @IsString()
  @MaxLength(50)
  abbreviation: string;
  @Expose()
  @IsUrl()
  @IsOptional()
  web?: string;
}
