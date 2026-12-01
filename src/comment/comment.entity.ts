import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Post } from '../post/post.entity';
import { User } from '../user/user.entity';

// A member's reply to a post in their project's feed
// Adding a soft delete here requires revisiting CommentService's queries, which
// read with withDeleted to keep soft-deleted authors
@Entity()
@Index(['post', 'creationDate'])
export class Comment {
  @PrimaryGeneratedColumn()
  id: number;
  @CreateDateColumn({ type: 'timestamptz' })
  creationDate: Date;
  @Column('text')
  body: string;
  // Deleting a post deletes its comments
  @ManyToOne(() => Post, { nullable: false, onDelete: 'CASCADE' })
  post: Post;
  @ManyToOne(() => User, { nullable: false })
  author: User;
}
