import { Column, Entity, PrimaryColumn } from 'typeorm';

// A refresh token carries a session id. Logging out stores it here until the
// token would have expired anyway, so only that session stops renewing.
@Entity()
export class RevokedSession {
  @PrimaryColumn('uuid')
  sessionId: string;
  @Column({ type: 'timestamptz' })
  expiresAt: Date;
}
