import {
  Column,
  Entity,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { Project } from './project.entity';

// A public list where a scraped project was read
@Entity()
@Unique(['project', 'sourceId'])
export class ProjectSource {
  @PrimaryGeneratedColumn()
  id: number;
  @ManyToOne(() => Project, (project) => project.sources, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  project: Project;
  // The id of the ingestion's source, e.g. utn-rectorado
  @Column()
  sourceId: string;
  // Who publishes the source
  @Column()
  name: string;
  // The project's own page or file in the source when it has one, or the list
  @Column()
  url: string;
  // The day the source was last read
  @Column({ type: 'date' })
  readOn: string;
  // The most specific source is 0
  @Column({ default: 0 })
  position: number;
}
