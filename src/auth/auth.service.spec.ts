import { Response } from 'express';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { getQueueToken } from '@nestjs/bull';
import { ConfigService } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';
import { AuthService } from './auth.service';
import { User, UserSystemRole } from '../user/user.entity';
import { TokenService } from './token.service';
import { TokenExpirationTimes } from '../utils/token-expiration/token-expiration-times';
import { RevokedSession } from './revoked-session.entity';
import { VerificationMessagesService } from '../email/verification-messages.service';
import { EntityMapperService } from '../utils/serialization/entity-mapper.service';
import {
  emailQueueProcessor,
  forgotPasswordEmailJob,
} from '../email/email.processor';
import { Unauthorized } from '../utils/exceptions/exceptions';
import * as argon2 from 'argon2';

describe('Auth service', () => {
  let service: AuthService;
  const userRepo = {
    findOne: jest.fn(),
    save: jest.fn(),
  };
  const revokedSessionRepo = { upsert: jest.fn(), delete: jest.fn() };
  const tokenService = {
    generateTokens: jest.fn(),
    checkRefreshToken: jest.fn(),
    clearTokenCookies: jest.fn(),
  };
  const verificationMessagesService = {
    checkVerificationEmailToken: jest.fn(),
  };
  const emailQueue = { add: jest.fn() };
  const logger = { setContext: jest.fn(), debug: jest.fn() };

  beforeEach(async () => {
    jest.resetAllMocks();
    emailQueue.add.mockResolvedValue(undefined);
    const moduleFixture = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: getRepositoryToken(User), useValue: userRepo },
        {
          provide: getRepositoryToken(RevokedSession),
          useValue: revokedSessionRepo,
        },
        { provide: TokenService, useValue: tokenService },
        {
          provide: TokenExpirationTimes,
          useValue: new TokenExpirationTimes({
            refreshToken: { value: 7, dimension: 'days' },
          }),
        },
        { provide: getQueueToken(emailQueueProcessor), useValue: emailQueue },
        { provide: ConfigService, useValue: {} },
        {
          provide: VerificationMessagesService,
          useValue: verificationMessagesService,
        },
        {
          provide: PinoLogger,
          useValue: logger,
        },
        {
          provide: EntityMapperService,
          useValue: { mapValue: (_: unknown, value: unknown) => value },
        },
      ],
    }).compile();

    service = moduleFixture.get(AuthService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('login', () => {
    it('should verify a dummy hash when the email is unknown', async () => {
      userRepo.findOne.mockResolvedValue(null);
      jest.spyOn(argon2, 'hash').mockResolvedValue('dummy-hash');
      const verify = jest.spyOn(argon2, 'verify').mockResolvedValue(false);

      await expect(
        service.login({
          email: 'unknown@example.com',
          password: 'Password_1',
        }),
      ).rejects.toBeInstanceOf(Unauthorized);

      expect(verify).toHaveBeenCalledWith('dummy-hash', 'Password_1');
    });

    it('should retry creating the dummy hash after a hashing failure', async () => {
      const password = 'Password_1';
      const user = {
        id: 1,
        password: await argon2.hash(password),
      };
      const tokens = { accessToken: 'access', refreshToken: 'refresh' };
      userRepo.findOne.mockResolvedValue(user);
      const hash = jest
        .spyOn(argon2, 'hash')
        .mockRejectedValueOnce(new Error('Dummy hash failed'))
        .mockResolvedValue('dummy-hash');
      tokenService.generateTokens.mockResolvedValue(tokens);

      await expect(
        service.login({ email: 'user1@example.com', password }),
      ).rejects.toThrow('Dummy hash failed');
      await expect(
        service.login({ email: 'user1@example.com', password }),
      ).resolves.toEqual(tokens);

      expect(tokenService.generateTokens).toHaveBeenCalledWith(user);
      expect(hash).toHaveBeenCalledTimes(2);
    });

    it.each([
      // argon2 0.28's defaults, as in the accounts created before the upgrade
      ['also verify the dummy hash', { memoryCost: 4096, parallelism: 1 }, 2],
      ['verify only the stored hash', {}, 1],
    ])(
      'should %s when the stored hash has parameters %j',
      async (_, options, calls) => {
        const password = await argon2.hash('Password_1', options);
        userRepo.findOne.mockResolvedValue({ id: 1, password });
        const verify = jest.spyOn(argon2, 'verify');

        await expect(
          service.login({ email: 'user1@example.com', password: 'wrong' }),
        ).rejects.toBeInstanceOf(Unauthorized);

        expect(verify).toHaveBeenCalledTimes(calls);
      },
    );
  });

  describe('forgotPassword', () => {
    it('should return without queueing an email when the email is unknown', async () => {
      userRepo.findOne.mockResolvedValue(null);

      await expect(
        service.forgotPassword({ email: 'unknown@example.com' }),
      ).resolves.toBeUndefined();

      expect(emailQueue.add).not.toHaveBeenCalled();
      expect(logger.debug).toHaveBeenCalledWith(
        'Password reset requested for an unknown account',
      );
    });

    it('should queue an email when the email is known', async () => {
      const user = { id: 1, email: 'user1@example.com' };
      userRepo.findOne.mockResolvedValue(user);

      await service.forgotPassword({ email: user.email });

      expect(emailQueue.add).toHaveBeenCalledWith(forgotPasswordEmailJob, user);
    });
  });

  describe('verifyEmail', () => {
    describe('when the current user no longer exists', () => {
      it('should throw Unauthorized without checking the token or saving', async () => {
        userRepo.findOne.mockResolvedValue(null);

        await expect(
          service.verifyEmail(
            { verificationToken: 'token' },
            {
              id: 1,
              user: 'Juan Rizzo',
              email: 'user1@example.com',
              isEmailVerified: false,
              systemRole: UserSystemRole.USER,
            },
          ),
        ).rejects.toBeInstanceOf(Unauthorized);
        expect(
          verificationMessagesService.checkVerificationEmailToken,
        ).not.toHaveBeenCalled();
        expect(userRepo.save).not.toHaveBeenCalled();
      });
    });
  });

  describe('logout', () => {
    const currentUser = {
      id: 1,
      user: 'Juan Rizzo',
      email: 'user1@example.com',
      isEmailVerified: true,
      systemRole: UserSystemRole.USER,
    };
    const response = { json: jest.fn() } as unknown as Response;

    beforeEach(() => {
      userRepo.findOne.mockResolvedValue({
        id: 1,
        refreshUserSecret: 'secret',
      });
    });

    it('should revoke only the session of the refresh token', async () => {
      tokenService.checkRefreshToken.mockReturnValue({
        isValid: true,
        sessionId: 'session-a',
      });

      const before = Date.now();
      await service.logout(currentUser, response, 'refresh');

      expect(revokedSessionRepo.upsert).toHaveBeenCalledWith(
        { sessionId: 'session-a', expiresAt: expect.any(Date) },
        ['sessionId'],
      );
      // A renewed token of the session can outlive the presented one
      const stored = revokedSessionRepo.upsert.mock.calls[0][0].expiresAt;
      expect(stored.getTime()).toBeGreaterThanOrEqual(
        before + 7 * 24 * 60 * 60 * 1000,
      );
      expect(userRepo.save).not.toHaveBeenCalled();
      expect(tokenService.clearTokenCookies).toHaveBeenCalledWith(response);
    });

    it('should only clear the cookies when there is no refresh token', async () => {
      await service.logout(currentUser, response);

      expect(revokedSessionRepo.upsert).not.toHaveBeenCalled();
      expect(userRepo.save).not.toHaveBeenCalled();
      expect(tokenService.clearTokenCookies).toHaveBeenCalledWith(response);
    });

    it('should rotate the user secret for a legacy refresh token without session id', async () => {
      tokenService.checkRefreshToken.mockReturnValue({ isValid: true });

      await service.logout(currentUser, response, 'refresh');

      expect(revokedSessionRepo.upsert).not.toHaveBeenCalled();
      expect(userRepo.save).toHaveBeenCalledTimes(1);
    });
  });
});
