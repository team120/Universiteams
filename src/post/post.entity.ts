import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Project } from '../project/project.entity';
import { User } from '../user/user.entity';

// A text update written by a member in their project's feed
// Adding a soft delete here requires revisiting PostService's queries, which
// read with withDeleted to keep soft-deleted authors
@Entity()
@Index(['project', 'creationDate'])
export class Post {
  @PrimaryGeneratedColumn()
  id: number;
  @CreateDateColumn({ type: 'timestamptz' })
  creationDate: Date;
  @Column('text')
  body: string;
  // Soft-deleting a project keeps its posts, as it keeps its enrollments
  @ManyToOne(() => Project, { nullable: false, onDelete: 'CASCADE' })
  project: Project;
  @ManyToOne(() => User, { nullable: false })
  author: User;
}
