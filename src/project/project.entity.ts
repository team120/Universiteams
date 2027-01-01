import { Enrollment, RequestState } from '../enrollment/enrollment.entity';
import {
  Index,
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  JoinTable,
  ManyToMany,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { ProjectSource } from './project-source.entity';
import { ResearchDepartment } from '../research-department/department.entity';
import { Interest } from '../interest/interest.entity';
import { Favorite } from '../favorite/favorite.entity';

export enum ProjectType {
  Informal = 'Informal',
  Formal = 'Formal',
}

export const isFavoriteColumn = 'project_isFavorite';
export const isDownColumn = 'project_isDown';
export const requestStateColumn = 'project_requestState';
export const requesterMessageColumn = 'project_requesterMessage';
export const adminMessageColumn = 'project_adminMessage';
export const requestEnrollmentCountColumn = 'project_requestEnrollmentCount';
export const senderNameColumn = 'project_senderName';

export enum ProjectLanguage {
  SPANISH = 'spanish',
  ENGLISH = 'english',
}

// Where a project comes from. A native project is published here by its members. A scraped
// project is read from a university's public list by the project ingestion: it has no members
// here, and each run of the ingestion writes its data again
export enum ProjectOrigin {
  Native = 'native',
  Scraped = 'scraped',
}

@Entity()
// Two universities can run projects with the same title, and a member can publish a project
// that a university also lists
@Index('UQ_project_native_name', ['name'], {
  unique: true,
  where: `"origin" = 'native'`,
})
@Index('UQ_project_scraped_external_code', ['externalCode'], {
  unique: true,
  where: `"origin" = 'scraped'`,
})
export class Project {
  @PrimaryGeneratedColumn()
  id: number;
  @CreateDateColumn({ type: 'date' })
  creationDate: string;
  @DeleteDateColumn()
  logicalDeleteDate: Date;
  @Column()
  name: string;
  @Column({ default: ProjectOrigin.Native })
  origin: ProjectOrigin;
  // The fields below are only set on scraped projects
  // The project's code in its university, normalized
  @Column({ nullable: true })
  externalCode: string;
  @Column({ type: 'date', nullable: true })
  startDate: string;
  @Column({ nullable: true })
  director: string;
  @Column({ nullable: true })
  coDirector: string;
  // Where the project was read, the most specific source first
  @OneToMany(() => ProjectSource, (source) => source.project, {
    cascade: ['insert'],
  })
  sources: ProjectSource[];
  @Column('text', { select: false, nullable: true })
  description: string;
  @Column({ type: 'date', nullable: true })
  endDate: string;
  @Column()
  type: ProjectType;
  @Column({ default: ProjectLanguage.SPANISH })
  language: ProjectLanguage;
  @Column({ nullable: true })
  web: string;
  @Column({ select: false, nullable: true })
  isDown: boolean;
  @Column({ select: false, nullable: true })
  isFavorite?: boolean;
  @Column({ select: false, nullable: true })
  requestState?: RequestState;
  @Column({ select: false, nullable: true })
  requesterMessage?: string;
  @Column({ select: false, nullable: true })
  adminMessage?: string;
  @Column({ select: false, nullable: true })
  senderName?: string;

  @ManyToMany(
    () => ResearchDepartment,
    (researchDepartment) => researchDepartment.projects,
    {
      cascade: ['insert'],
      onUpdate: 'CASCADE',
    },
  )
  @JoinTable({ name: 'project_research_department' })
  researchDepartments: ResearchDepartment[];

  @Column({ default: 0 })
  userCount: number;
  @Column({ select: false, default: 0 })
  requestEnrollmentCount: number;
  @OneToMany(() => Enrollment, (enrollment) => enrollment.project, {
    nullable: false,
    cascade: ['insert'],
    onUpdate: 'CASCADE',
  })
  enrollments: Enrollment[];

  @ManyToMany(() => Interest, (interest) => interest.projects, {
    nullable: true,
    cascade: ['insert'],
    onUpdate: 'CASCADE',
  })
  @JoinTable({ name: 'project_interest' })
  interests: Interest[];

  @Column({ default: 0 })
  favoriteCount: number;

  @OneToMany(() => Favorite, (favorite) => favorite.project, {
    nullable: true,
    cascade: ['insert'],
    onUpdate: 'CASCADE',
  })
  favorites: Favorite[];
}
