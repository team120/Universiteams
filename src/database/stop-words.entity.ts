import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity()
@Index('stop_words_idx', { synchronize: false })
export class StopWords {
  @PrimaryGeneratedColumn()
  id: number;
  @Column()
  language: string;
  @Column()
  word: string;
}
