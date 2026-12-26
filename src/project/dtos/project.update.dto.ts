import { Exclude, Expose } from 'class-transformer';
import {
  IsOptional,
  IsArray,
  IsNumber,
  IsString,
  IsDateString,
  IsEnum,
  IsNotEmpty,
  MaxLength,
  ArrayMaxSize,
} from 'class-validator';
import { ExposeType } from '../../utils/decorators/expose-type.decorator';
import { ProjectType } from '../project.entity';

@Exclude()
export class ProjectUpdateDto {
  @Expose()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  name?: string;
  @Expose()
  @IsOptional()
  @IsEnum(ProjectType)
  type?: ProjectType;
  @Expose()
  @IsOptional()
  @IsString()
  @MaxLength(10000)
  description?: string;
  @Expose()
  @IsOptional()
  @IsDateString()
  endDate?: string;
  @Expose()
  @IsOptional()
  @IsString()
  @MaxLength(2048)
  web?: string;
  @IsArray()
  @IsOptional()
  @IsNumber({}, { each: true })
  @ExposeType(Number)
  interestsIds?: number[];
  @IsArray()
  @IsOptional()
  @IsNumber({}, { each: true })
  @ExposeType(Number)
  researchDepartmentsIds?: number[];
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @MaxLength(100, { each: true })
  @IsOptional()
  @Expose()
  interestsToCreate?: string[];
}
