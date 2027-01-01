import { Exclude, Expose, Transform } from 'class-transformer';
import { ResearchDepartmentShowDto } from '../../research-department/dtos/department.show.dto';
import { EnrollmentShowDto } from '../../enrollment/dtos/enrollment.show.dto';
import { InterestShowDto } from '../../interest/dtos/interest.show.dto';
import { ProjectLanguage, ProjectOrigin, ProjectType } from '../project.entity';
import { ExposeType } from '../../utils/decorators/expose-type.decorator';
import { RequestState } from '../../enrollment/enrollment.entity';
import { projectSummary } from '../project.summary';

// A public list where a scraped project was read
@Exclude()
export class ProjectSourceShowDto {
  // The id of the source, e.g. utn-rectorado
  @Expose({ name: 'sourceId' })
  id: string;
  // Who publishes the source
  @Expose()
  name: string;
  // The project's own page or file in the source when it has one, or the list
  @Expose()
  url: string;
  // The day the source was last read (YYYY-MM-DD)
  @Expose()
  readOn: string;
}

@Exclude()
export class ProjectInListDto {
  @ExposeType(Number)
  id: number;
  @Expose()
  name: string;
  @Expose()
  type: ProjectType;
  // native: published here by its members. scraped: read from a university's
  // public list; it has no members here, and the fields below are only set then
  @Expose()
  origin: ProjectOrigin;
  // The project's code in its university
  @Expose()
  externalCode: string | null;
  @Expose()
  startDate: string | null;
  @Expose()
  director: string | null;
  @Expose()
  coDirector: string | null;
  // Where a scraped project was read, the most specific source first. Empty
  // for a native project
  @ExposeType(ProjectSourceShowDto)
  sources: ProjectSourceShowDto[];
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
