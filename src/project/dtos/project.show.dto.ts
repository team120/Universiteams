import { Exclude, Expose, Transform } from 'class-transformer';
import { ResearchDepartmentShowDto } from '../../research-department/dtos/department.show.dto';
import { EnrollmentShowDto } from '../../enrollment/dtos/enrollment.show.dto';
import { InterestShowDto } from '../../interest/dtos/interest.show.dto';
import { ProjectLanguage, ProjectType } from '../project.entity';
import { ExposeType } from '../../utils/decorators/expose-type.decorator';
import { RequestState } from '../../enrollment/enrollment.entity';
import { projectSummary } from '../project.summary';

@Exclude()
export class ProjectInListDto {
  @ExposeType(Number)
  id: number;
  @Expose()
  name: string;
  @Expose()
  type: ProjectType;
  @Expose()
  language: ProjectLanguage;
  @Expose()
  web: string;
  // Computed from the description, which the list doesn't expose. Left out
  // where the description isn't loaded (e.g. a user's projects)
  @Expose()
  @Transform(({ obj }: { obj: { description?: string | null } }) =>
    obj.description === undefined ? undefined : projectSummary(obj.description),
  )
  summary?: string | null;
  @ExposeType(Number)
  userCount: number;
  @ExposeType(Number)
  favoriteCount: number;
  @Expose()
  creationDate: string;
  @Expose()
  endDate: string;
  @ExposeType(Boolean)
  isDown: boolean;
  @ExposeType(Boolean)
  isFavorite?: boolean;
  @Expose()
  requestState?: RequestState;
  @Expose()
  requesterMessage?: string;
  @Expose()
  adminMessage?: string;
  @Expose()
  senderName?: string;
  @ExposeType(Number)
  requestEnrollmentCount: number;
  @ExposeType(ResearchDepartmentShowDto)
  researchDepartments: ResearchDepartmentShowDto[];
  @ExposeType(InterestShowDto)
  interests: InterestShowDto[];
  @ExposeType(EnrollmentShowDto)
  enrollments: EnrollmentShowDto[];
}

@Exclude()
export class ProjectSingleDto extends ProjectInListDto {
  // A single project has the full description instead
  @Exclude()
  summary?: string | null;
  @Expose()
  description: string;
}

export class ProjectsResult {
  projects: ProjectInListDto[];
  suggestedSearchTerms?: string[];
  projectCount: number;
}
