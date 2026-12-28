import {
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  Entity,
  OneToMany,
  ManyToMany,
  CreateDateColumn,
  DeleteDateColumn,
  Unique,
} from 'typeorm';
import { Project } from '../project/project.entity';
import { UserAffiliation } from '../user-affiliation/user-affiliation.entity';
import { Facility } from '../facility/facility.entity';

@Entity()
@Unique(['name', 'facility'])
export class ResearchDepartment {
  @PrimaryGeneratedColumn()
  id: number;
  @CreateDateColumn({ type: 'date' })
  creationDate: string;
  @DeleteDateColumn()
  logicalDeleteDate: Date;
  @Column()
  name: string;
  @Column()
  abbreviation: string;
  @Column({ nullable: true })
  web: string;

  @ManyToOne(() => Facility, (facility) => facility.researchDepartments, {
    nullable: false,
    cascade: ['insert'],
    onUpdate: 'CASCADE',
  })
  facility: Facility;

  @OneToMany(
    () => UserAffiliation,
    (userAffiliation) => userAffiliation.researchDepartment,
    {
      nullable: true,
      cascade: ['insert'],
      onUpdate: 'CASCADE',
    },
  )
  usersAffiliations: UserAffiliation[];

  // A department with projects can't be deleted. TypeORM's default is CASCADE
  @ManyToMany(() => Project, (project) => project.researchDepartments, {
    nullable: true,
    cascade: ['insert'],
    onUpdate: 'CASCADE',
    onDelete: 'NO ACTION',
  })
  projects: Project[];
}
