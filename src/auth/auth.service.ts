import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, Repository } from 'typeorm';
import { User } from '../user/user.entity';
import { LoginDto } from './dtos/login.dto';
import {
  BadRequest,
  DbException,
  NotFound,
  Unauthorized,
} from '../utils/exceptions/exceptions';
import { RegisterDto } from './dtos/register.dto';
import { TokenService } from './token.service';
import { VerifyDto } from './dtos/verify.dto';
import { CurrentUserWithoutTokens } from './dtos/current-user.dto';
import { VerificationMessagesService } from '../email/verification-messages.service';
import {
  ForgetPasswordDto,
  ResetPasswordDto,
} from './dtos/forget-password.dto';
import { PinoLogger } from 'nestjs-pino';
import * as argon2 from 'argon2';
import { v4 as uuid } from 'uuid';
import { Queue } from 'bull';
import { InjectQueue } from '@nestjs/bull';
import { SecretsVaultKeys } from '../utils/secrets';
import { ConfigService } from '@nestjs/config';
import { ProfileInputDto, ProfileOutputDto } from './dtos/profile.dto';
import { Interest } from '../interest/interest.entity';
import { EntityMapperService } from '../utils/serialization/entity-mapper.service';
import { UserAffiliation } from '../user-affiliation/user-affiliation.entity';
import { Response } from 'express';
import { add } from 'date-fns';
import {
  AcceptedTokens,
  TokenExpirationTimes,
} from '../utils/token-expiration/token-expiration-times';
import { RevokedSession } from './revoked-session.entity';
import {
  emailQueueProcessor,
  emailVerificationEmailJob,
  forgotPasswordEmailJob,
} from '../email/email.processor';
import { randomUUID } from 'crypto';

@Injectable()
export class AuthService {
  private dummyPasswordHash?: Promise<string>;

  constructor(
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @InjectRepository(RevokedSession)
    private readonly revokedSessionRepo: Repository<RevokedSession>,
    private readonly tokenService: TokenService,
    private readonly tokenExpirationTimes: TokenExpirationTimes,
    @InjectQueue(emailQueueProcessor)
    private readonly emailQueue: Queue,
    private readonly config: ConfigService,
    private readonly verificationMessageService: VerificationMessagesService,
    private readonly logger: PinoLogger,
    private readonly entityMapper: EntityMapperService,
  ) {
    this.logger.setContext(AuthService.name);
  }

  async login(loginDto: LoginDto) {
    const user = await this.userRepo
      .findOne({ where: { email: loginDto.email } })
      .catch((e: Error) => {
        throw new DbException(e.message, e.stack);
      });
    const dummyHash = await this.getDummyPasswordHash();
    if (!user) {
      await argon2.verify(dummyHash, loginDto.password);
      throw new Unauthorized('Credenciales inválidas');
    }

    const [hashMatches] = await Promise.all([
      argon2.verify(user.password, loginDto.password),
      // Hashes made before argon2 0.45 use cheaper parameters, so checking one is about five
      // times faster: check the dummy one too, or the time would tell these accounts apart.
      argon2.needsRehash(user.password) &&
        argon2.verify(dummyHash, loginDto.password),
    ]);
    if (!hashMatches) throw new Unauthorized('Credenciales inválidas');

    return this.tokenService.generateTokens(user);
  }

  async register(registerDto: RegisterDto) {
    const user = await this.userRepo
      .findOne({ where: { email: registerDto.email } })
      .catch((e: Error) => {
        throw new DbException(e.message, e.stack);
      });
    if (user) throw new BadRequest(`${registerDto.email} ya esta en uso`);

    const userToInsert = {
      ...registerDto,
      password: await argon2.hash(registerDto.password),
    };
    const insertedUser = await this.userRepo
      .save(userToInsert)
      .catch((e: Error) => {
        throw new DbException(e.message, e.stack);
      });

    await this.emailQueue.add(emailVerificationEmailJob, insertedUser);

    return this.tokenService.generateTokens(insertedUser);
  }

  async verifyEmail(
    verifyDto: VerifyDto,
    currentUser: CurrentUserWithoutTokens,
  ) {
    const user = await this.userRepo
      .findOne({
        where: {
          id: currentUser.id,
        },
      })
      .catch((e: Error) => {
        throw new DbException(e.message, e.stack);
      });

    if (!user) throw new Unauthorized('Usuario no encontrado');

    await this.verificationMessageService.checkVerificationEmailToken(
      verifyDto.verificationToken,
      user,
    );

    user.isEmailVerified = true;
    await this.userRepo.save(user).catch((e: Error) => {
      throw new DbException(e.message, e.stack);
    });

    return user;
  }

  async forgotPassword(forgetPasswordDto: ForgetPasswordDto) {
    const user = await this.userRepo
      .findOne({ where: { email: forgetPasswordDto.email } })
      .catch((e: Error) => {
        throw new DbException(e.message, e.stack);
      });

    if (!user) {
      this.logger.debug('Password reset requested for an unknown account');
      return;
    }

    await this.emailQueue
      .add(forgotPasswordEmailJob, user)
      .catch((err: Error) => {
        this.logger.error(err, err.message);
      });
  }

  private getDummyPasswordHash() {
    return (this.dummyPasswordHash ??= argon2
      .hash(randomUUID())
      .catch((e: Error) => {
        this.dummyPasswordHash = undefined;
        throw e;
      }));
  }

  async resetPassword(resetPasswordDto: ResetPasswordDto) {
    const decodedToken = this.verificationMessageService.checkVerificationToken(
      resetPasswordDto.verificationToken,
      this.config.get(
        SecretsVaultKeys.FORGET_PASSWORD_VERIFICATION_LINK_SECRET,
      ),
    );

    const user = await this.checkEmail(decodedToken.email);

    await this.verificationMessageService.checkForgetPasswordToken(
      decodedToken,
      user,
    );

    const newPassword = await argon2.hash(resetPasswordDto.password);
    await this.userRepo
      .update(user.id, { password: newPassword, refreshUserSecret: uuid() })
      .catch((e: Error) => {
        throw new DbException(e.message, e.stack);
      });
  }

  private async checkEmail(email: string) {
    const user = await this.userRepo
      .findOne({
        where: {
          email: email,
        },
      })
      .catch((e: Error) => {
        throw new DbException(e.message, e.stack);
      });

    if (!user)
      throw new BadRequest(
        'Esa dirección de correo electrónico no está asociada a una cuenta registrada',
      );

    return user;
  }

  async saveProfile(
    currentUser: CurrentUserWithoutTokens,
    profileDto: ProfileInputDto,
  ) {
    const queryRunner = this.userRepo.manager.connection.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const user = await queryRunner.manager
        .findOne(User, {
          where: {
            id: currentUser.id,
          },
        })
        .catch((e: Error) => {
          throw new DbException(e.message, e.stack);
        });

      if (!user) throw new Unauthorized('Usuario no encontrado');

      const interestIds: { id: number }[] =
        profileDto.interestsIds.map((id) => ({
          id: id,
        })) ?? [];
      if (profileDto.interestsToCreate?.length > 0) {
        const interests = profileDto.interestsToCreate.map((interest) => ({
          name: interest,
        }));
        const result = await queryRunner.manager
          .save(Interest, interests)
          .catch((e: Error) => {
            throw new DbException(e.message, e.stack);
          });

        for (const interest of result) {
          interestIds.push({ id: interest.id });
        }
      }

      user.interests = interestIds as Interest[];

      await queryRunner.manager.save(user).catch((e: Error) => {
        throw new DbException(e.message, e.stack);
      });

      const userAffiliations: Partial<UserAffiliation>[] =
        profileDto.researchDepartments.map((researchDepartment) => ({
          researchDepartmentId: researchDepartment.id,
          userId: user.id,
          currentType: researchDepartment.currentType,
        })) ?? [];

      // Fetch existing affiliations
      const existingAffiliations = await queryRunner.manager.find(
        UserAffiliation,
        {
          where: { userId: user.id },
        },
      );

      // Determine affiliations to add and remove
      const affiliationsToAdd = userAffiliations.filter(
        (newAff) =>
          !existingAffiliations.some(
            (existingAff) =>
              existingAff.researchDepartmentId === newAff.researchDepartmentId,
          ),
      );

      const affiliationsToRemove = existingAffiliations.filter(
        (existingAff) =>
          !userAffiliations.some(
            (newAff) =>
              newAff.researchDepartmentId === existingAff.researchDepartmentId,
          ),
      );

      // Add new affiliations
      await queryRunner.manager
        .save(UserAffiliation, affiliationsToAdd)
        .catch((e: Error) => {
          throw new DbException(e.message, e.stack);
        });

      // Remove old affiliations
      await queryRunner.manager
        .remove(UserAffiliation, affiliationsToRemove)
        .catch((e: Error) => {
          throw new DbException(e.message, e.stack);
        });

      await queryRunner.commitTransaction();
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  async getProfile(
    currentUser: CurrentUserWithoutTokens,
  ): Promise<ProfileOutputDto> {
    const user = await this.userRepo
      .findOne({
        where: {
          id: currentUser.id,
        },
        relations: [
          'interests',
          'userAffiliations',
          'userAffiliations.researchDepartment',
          'userAffiliations.researchDepartment.facility',
          'userAffiliations.researchDepartment.facility.institution',
        ],
      })
      .catch((e: Error) => {
        throw new DbException(e.message, e.stack);
      });

    if (!user) throw new Unauthorized('Usuario no encontrado');

    return this.entityMapper.mapValue(ProfileOutputDto, user);
  }

  async logout(
    currentUser: CurrentUserWithoutTokens,
    response: Response,
    refreshToken?: string,
  ) {
    this.logger.debug('Logging out user', currentUser);
    const user = await this.userRepo.findOne({
      where: { id: currentUser.id },
    });
    if (!user) throw new NotFound('Usuario no encontrado');
    // End only this session: revoke the id of its refresh token, then clear the cookies
    const refreshResult = refreshToken
      ? this.tokenService.checkRefreshToken(
          refreshToken,
          user.refreshUserSecret,
        )
      : undefined;
    if (refreshResult?.isValid) {
      if (refreshResult.sessionId) {
        await this.revokedSessionRepo.upsert(
          {
            sessionId: refreshResult.sessionId,
            // Renewals sign newer tokens with the same session id, so keep the
            // revocation until the latest possible one has expired
            expiresAt: add(
              new Date(),
              this.tokenExpirationTimes.getTokenExpirationInDurationFormat(
                AcceptedTokens.RefreshToken,
              ),
            ),
          },
          ['sessionId'],
        );
      } else {
        // Token issued before sessions had ids: the only way to end it is the user secret
        user.refreshUserSecret = uuid();
        await this.userRepo.save(user);
      }
    }
    await this.revokedSessionRepo.delete({ expiresAt: LessThan(new Date()) });
    this.tokenService.clearTokenCookies(response);
    return response.json(
      this.entityMapper.mapValue(CurrentUserWithoutTokens, currentUser),
    );
  }
}
