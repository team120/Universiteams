import { Exclude, Expose } from 'class-transformer';
import {
  IsOptional,
  IsNotEmpty,
  IsUrl,
  IsString,
  IsInt,
  MaxLength,
} from 'class-validator';

@Exclude()
export class ResearchDepartmentCreateDto {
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
  @Expose()
  @IsNotEmpty()
  @IsInt()
  facilityId: number;
}
