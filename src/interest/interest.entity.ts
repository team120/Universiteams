import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  ManyToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Project } from '../project/project.entity';
import { User } from '../user/user.entity';

@Entity()
export class Interest {
  @PrimaryGeneratedColumn()
  id: number;
  @CreateDateColumn({ type: 'date' })
  creationDate: string;
  @DeleteDateColumn()
  logicalDeleteDate: Date;
  @Column({ unique: true })
  name: string;
  @Column({ default: false })
  verified: boolean;

  @ManyToMany(() => Project, (project) => project.interests, {
    nullable: true,
    onUpdate: 'CASCADE',
    onDelete: 'NO ACTION',
  })
  projects: Project[];

  @ManyToMany(() => User, (user) => user.interests, {
    nullable: true,
    onUpdate: 'CASCADE',
    onDelete: 'NO ACTION',
  })
  users: User[];
}
