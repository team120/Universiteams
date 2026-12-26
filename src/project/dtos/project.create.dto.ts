import { Exclude, Expose } from 'class-transformer';
import {
  IsOptional,
  IsNotEmpty,
  IsArray,
  IsNumber,
  IsString,
  IsEnum,
  IsDateString,
  ArrayNotEmpty,
  ArrayMaxSize,
  MaxLength,
} from 'class-validator';
import { ExposeType } from '../../utils/decorators/expose-type.decorator';
import { ProjectLanguage, ProjectType } from '../project.entity';

@Exclude()
export class ProjectCreateDto {
  @Expose()
  @IsNotEmpty()
  @IsString()
  @MaxLength(200)
  name: string;
  @Expose()
  @IsNotEmpty()
  @IsEnum(ProjectType)
  type: ProjectType;
  @Expose()
  @IsEnum(ProjectLanguage)
  @IsNotEmpty()
  language: ProjectLanguage;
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
  @ArrayNotEmpty()
  @IsNumber({}, { each: true })
  @ExposeType(Number)
  interestsIds: number[];
  @IsArray()
  @ArrayNotEmpty()
  @IsNumber({}, { each: true })
  @ExposeType(Number)
  researchDepartmentsIds: number[];
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @MaxLength(100, { each: true })
  @IsOptional()
  @Expose()
  interestsToCreate?: string[];
}
