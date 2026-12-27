import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { DataSource, DeepPartial } from 'typeorm';
import { User } from '../../src/user/user.entity';
import { RegisterDto } from '../../src/auth/dtos/register.dto';
import * as setCookieParser from 'set-cookie-parser';
import { EmailMessage, EMAIL_SENDERS } from '../../src/email/email.processor';
import { createAuthTestModule } from './auth.e2e-module';
import { VerificationMessagesService } from '../../src/email/verification-messages.service';
import * as cookieParser from 'cookie-parser';
import { TokenExpirationTimes } from '../../src/utils/token-expiration/token-expiration-times';
import { TokenExpirationTimesFake } from '../utils/token-expiration-times.fake';
import { SendGridEmailSender } from '../../src/email/sendgrid.email-sender';
import { SendInBlueEmailSender } from '../../src/email/sendinblue.email-sender';
import { NodemailerEmailSender } from '../../src/email/nodemailer.email-sender';
import { LoginDto } from '../../src/auth/dtos/login.dto';
import { getQueueToken } from '@nestjs/bull';
import { Queue } from 'bull';
import { ResetPasswordDto } from '../../src/auth/dtos/forget-password.dto';
import { randomUUID } from 'crypto';
import { routeConflictPolicy } from '../../src/utils/route-conflict.options';
import { authThrottle, throttledMessage } from '../../src/auth/auth-throttle';
import { resetThrottling } from '../utils/throttler.e2e';

describe('auth', () => {
  let app: INestApplication;
  let conn: DataSource;
  const emailSendersMock = [
    {
      sendMail: jest.fn(),
    },
    {
      sendMail: jest.fn(),
    },
    {
      sendMail: jest.fn(),
    },
  ];
  const tokenExpirationTimesTesting = new TokenExpirationTimesFake({
    accessToken: {
      value: 15,
      dimension: 'minutes',
    },
    refreshToken: { value: 7, dimension: 'days' },
    emailVerificationToken: {
      value: 30,
      dimension: 'minutes',
    },
  });

  const createApp = async () => {
    const module = await createAuthTestModule()
      .overrideProvider(SendGridEmailSender)
      .useValue({})
      .overrideProvider(SendInBlueEmailSender)
      .useValue({})
      .overrideProvider(NodemailerEmailSender)
      .useValue({})
      .overrideProvider(EMAIL_SENDERS)
      .useValue(emailSendersMock)
      .overrideProvider(TokenExpirationTimes)
      .useValue(tokenExpirationTimesTesting)
      .compile();

    const nestApp = module.createNestApplication({ routeConflictPolicy });

    nestApp.use(cookieParser());
    try {
      await nestApp.init();

      const dataSource = nestApp.get(DataSource);
      await dataSource.runMigrations();
      return { nestApp, dataSource };
    } catch (error) {
      // Nothing else holds this app yet: close it so its connections don't keep Jest running
      await nestApp.close();
      throw error;
    }
  };

  beforeAll(async () => {
    ({ nestApp: app, dataSource: conn } = await createApp());
  });
  afterEach(async () => {
    for (const emailSenderMock of emailSendersMock) {
      emailSenderMock.sendMail.mockReset();
    }
    // The fake lives for the whole suite: a test that fails between set() and
    // restore() must not change the next test's token lifetimes
    tokenExpirationTimesTesting.restore();
    await resetThrottling(app);
  });
  afterAll(async () => {
    await app?.close();
  });

  describe('login', () => {
    describe('when supplied credentials are valid', () => {
      it('should return an auth token', async () => {
        const res = await request(app.getHttpServer())
          .post('/auth/login')
          .send({ email: 'user1@example.com', password: 'Password_1' });

        expect(res.status).toBe(200);
        expect(res.body.email).toBe('user1@example.com');
        expect(res.body.id).toBe(1);
        expect(res.body.user).toBe('Juan Rizzo');
        expect(res.body.password).not.toBeDefined();

        const accessTokenCookie = setCookieParser.parse(
          res.header['set-cookie'][0],
        )[0];

        expect(accessTokenCookie.value).toMatch(/Bearer\s\w+/gm);
        expect(accessTokenCookie.httpOnly).toBe(true);
        expect(accessTokenCookie.sameSite).toBe('None');
        expect(accessTokenCookie.secure).toBe(true);
      });
    });
    describe('when cookies are configured with SECURE_COOKIE=false and SAME_SITE_POLICY=lax', () => {
      const originalEnv = {
        SAME_SITE_POLICY: process.env.SAME_SITE_POLICY,
        SECURE_COOKIE: process.env.SECURE_COOKIE,
      };
      let suiteApp: INestApplication;
      let suiteConn: DataSource;
      // TokenService reads the cookie settings in its constructor, so these
      // tests need their own app, built after the variables change
      beforeAll(async () => {
        process.env.SAME_SITE_POLICY = 'lax';
        process.env.SECURE_COOKIE = 'false';
        suiteApp = app;
        suiteConn = conn;
        // Swap only once the app is up, so a failed setup leaves the suite's app in place
        ({ nestApp: app, dataSource: conn } = await createApp());
      });
      afterAll(async () => {
        if (app !== suiteApp) await app.close();
        app = suiteApp;
        conn = suiteConn;
        // Assigning undefined would store the string "undefined"
        for (const [key, value] of Object.entries(originalEnv)) {
          if (value === undefined) delete process.env[key];
          else process.env[key] = value;
        }
      });

      it('should set both token cookies without Secure and with SameSite=Lax', async () => {
        const res = await request(app.getHttpServer())
          .post('/auth/login')
          .send({ email: 'user1@example.com', password: 'Password_1' });

        expect(res.status).toBe(200);
        const cookies = setCookieParser.parse(res.header['set-cookie']);
        expect(cookies.map((cookie) => cookie.name)).toEqual([
          'accessToken',
          'refreshToken',
        ]);
        for (const cookie of cookies) {
          expect(cookie.secure).toBeUndefined();
          expect(cookie.sameSite).toBe('Lax');
          expect(cookie.httpOnly).toBe(true);
        }
      });
    });
    describe('when supplied email is not valid', () => {
      it('should return a validation error', async () => {
        await request(app.getHttpServer())
          .post('/auth/login')
          .send({ email: 'user1', password: 'Password_1' })
          .then((res) => {
            expect(res.status).toBe(400);
            expect(res.body.message[0]).toBe('email must be an email');
            expect(res.body.accessToken).not.toBeDefined();
          });
      });
    });
    describe('when no user has that email', () => {
      it('should return unauthorized without revealing more details', async () => {
        await request(app.getHttpServer())
          .post('/auth/login')
          .send({ email: 'user10045654@example.com', password: 'Password_1' })
          .then((res) => {
            expect(res.status).toBe(401);
            expect(res.body.message).toBe('No autorizado');
            expect(res.body.accessToken).not.toBeDefined();
          });
      });
    });
    describe('when there is a matching user but the supplied password is incorrect', () => {
      it('should return unauthorized without revealing more details', async () => {
        await request(app.getHttpServer())
          .post('/auth/login')
          .send({ email: 'user1@example.com', password: 'password2' })
          .then((res) => {
            expect(res.status).toBe(401);
            expect(res.body.message).toBe('No autorizado');
            expect(res.body.accessToken).not.toBeDefined();
          });
      });
    });

    it('should return the same response for an unknown email and a wrong password', async () => {
      const unknownEmail = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'unknown@example.com', password: 'Password_1' });
      const wrongPassword = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'user1@example.com', password: 'wrong-password' });

      expect(unknownEmail.status).toBe(wrongPassword.status);
      expect(unknownEmail.body).toEqual(wrongPassword.body);
    });
  });

  describe('logout', () => {
    it('should answer 200 OK and delete the token cookies', async () => {
      const loginRes = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'user1@example.com', password: 'Password_1' });
      expect(loginRes.status).toBe(200);

      const res = await request(app.getHttpServer())
        .post('/auth/logout')
        .set('Cookie', loginRes.header['set-cookie']);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ id: 1, email: 'user1@example.com' });
      const cookies = setCookieParser.parse(res.header['set-cookie']);
      for (const name of ['accessToken', 'refreshToken']) {
        const cookie = cookies.find((c) => c.name === name);
        expect(cookie?.value).toBe('');
        expect(cookie?.path).toBe('/');
        expect(cookie?.httpOnly).toBe(true);
        expect(cookie?.sameSite).toBe('None');
        expect(cookie?.secure).toBe(true);
        expect(cookie?.expires?.getTime()).toBeLessThanOrEqual(Date.now());
      }
    });

    describe('when the user has another open session', () => {
      const login = async () => {
        const res = await request(app.getHttpServer())
          .post('/auth/login')
          .send({ email: 'user1@example.com', password: 'Password_1' });
        expect(res.status).toBe(200);
        return res.header['set-cookie'] as string[];
      };

      it('should end only the session that logged out', async () => {
        const sessionA = await login();
        const sessionB = await login();

        const logoutRes = await request(app.getHttpServer())
          .post('/auth/logout')
          .set('Cookie', sessionA);
        expect(logoutRes.status).toBe(200);

        // Session B has only its refresh token, as once its access token expired
        const meB = await request(app.getHttpServer())
          .get('/auth/me')
          .set('Cookie', sessionB[1]);
        expect(meB.status).toBe(200);
        expect(meB.body).toMatchObject({ id: 1, email: 'user1@example.com' });

        // Session A's refresh token no longer renews anything
        const meA = await request(app.getHttpServer())
          .get('/auth/me')
          .set('Cookie', sessionA[1]);
        expect(meA.status).toBe(401);
        expect(meA.body.message).toBe('No autorizado');
      });
    });
  });

  describe('me', () => {
    const login = async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'user1@example.com', password: 'Password_1' });
      expect(res.status).toBe(200);
      return {
        accessTokenCookie: res.header['set-cookie'][0],
        refreshTokenCookie: res.header['set-cookie'][1],
      };
    };
    const expectUser1WithClaims = (body: Record<string, unknown>) => {
      expect(Object.keys(body).sort()).toEqual(
        [
          'email',
          'exp',
          'iat',
          'id',
          'isEmailVerified',
          'systemRole',
          'user',
        ].sort(),
      );
      expect(body).toMatchObject({
        id: 1,
        user: 'Juan Rizzo',
        email: 'user1@example.com',
        isEmailVerified: true,
        systemRole: 'user',
      });
    };

    afterEach(() => tokenExpirationTimesTesting.restore());

    describe('when the access token is valid', () => {
      it('should return the user and the token claims, without new cookies', async () => {
        const { accessTokenCookie } = await login();

        const res = await request(app.getHttpServer())
          .get('/auth/me')
          .set('Cookie', accessTokenCookie);

        expect(res.status).toBe(200);
        expectUser1WithClaims(res.body);
        expect(res.body.exp).toBeGreaterThan(Date.now() / 1000);
        expect(res.header['set-cookie']).toBeUndefined();
      });
    });
    describe('when no cookies are sent', () => {
      it('should return unauthorized', async () => {
        const res = await request(app.getHttpServer()).get('/auth/me');

        expect(res.status).toBe(401);
        expect(res.body.message).toBe('No autorizado');
      });
    });
    describe('when the access token is not a valid jwt and there is no refresh token', () => {
      it('should return unauthorized', async () => {
        const res = await request(app.getHttpServer())
          .get('/auth/me')
          .set('Cookie', 'accessToken=Bearer not-a-jwt');

        expect(res.status).toBe(401);
        expect(res.body.message).toBe('No autorizado');
      });
    });
    describe('when the access token is expired', () => {
      let expiredAccessTokenCookie: string;
      let validRefreshTokenCookie: string;
      beforeEach(async () => {
        tokenExpirationTimesTesting.set({
          accessToken: { value: 0, dimension: 'seconds' },
        });
        const cookies = await login();
        expiredAccessTokenCookie = cookies.accessTokenCookie;
        validRefreshTokenCookie = cookies.refreshTokenCookie;
        tokenExpirationTimesTesting.restore();
      });

      describe('and the refresh token is valid', () => {
        it('should return the user with the new token claims and set fresh token cookies', async () => {
          const res = await request(app.getHttpServer())
            .get('/auth/me')
            .set(
              'Cookie',
              `${expiredAccessTokenCookie}; ${validRefreshTokenCookie}`,
            );

          expect(res.status).toBe(200);
          expectUser1WithClaims(res.body);
          expect(res.body.exp).toBeGreaterThan(Date.now() / 1000);

          const cookies = setCookieParser.parse(res.header['set-cookie']);
          expect(cookies.map((cookie) => cookie.name)).toEqual([
            'accessToken',
            'refreshToken',
          ]);
          const newAccessToken = cookies[0].value;
          expect(newAccessToken).toMatch(/Bearer\s\w+/gm);

          // The new access token authenticates on its own
          const next = await request(app.getHttpServer())
            .get('/auth/me')
            .set('Cookie', `accessToken=${newAccessToken}`);
          expect(next.status).toBe(200);
          expect(next.body.exp).toBe(res.body.exp);
        });
      });
      describe('and the access token cookie is already gone (it expires with the token)', () => {
        it('should renew the tokens with the refresh token alone', async () => {
          const res = await request(app.getHttpServer())
            .get('/auth/me')
            .set('Cookie', validRefreshTokenCookie);

          expect(res.status).toBe(200);
          expectUser1WithClaims(res.body);
          expect(res.body.exp).toBeGreaterThan(Date.now() / 1000);
          const cookies = setCookieParser.parse(res.header['set-cookie']);
          expect(cookies.map((cookie) => cookie.name)).toEqual([
            'accessToken',
            'refreshToken',
          ]);
        });
      });
      describe('and the user was deleted', () => {
        beforeEach(async () => {
          await conn.getRepository(User).softDelete({ id: 1 });
        });
        afterEach(async () => {
          await conn.getRepository(User).restore({ id: 1 });
        });

        it('should return unauthorized, not a server error', async () => {
          const res = await request(app.getHttpServer())
            .get('/auth/me')
            .set(
              'Cookie',
              `${expiredAccessTokenCookie}; ${validRefreshTokenCookie}`,
            );

          expect(res.status).toBe(401);
          expect(res.body.message).toBe('No autorizado');
          expect(res.header['set-cookie']).toBeUndefined();
        });
      });
      describe('and there is no refresh token', () => {
        it('should return unauthorized', async () => {
          const res = await request(app.getHttpServer())
            .get('/auth/me')
            .set('Cookie', expiredAccessTokenCookie);

          expect(res.status).toBe(401);
          expect(res.body.message).toBe('No autorizado');
          expect(res.header['set-cookie']).toBeUndefined();
        });
      });
      describe('and the user logged out (the refresh token was revoked)', () => {
        let originalSecret: string;
        beforeEach(async () => {
          originalSecret = (
            await conn.getRepository(User).findOne({ where: { id: 1 } })
          ).refreshUserSecret;
          await conn
            .getRepository(User)
            .update({ id: 1 }, { refreshUserSecret: randomUUID() });
        });
        afterEach(async () => {
          await conn
            .getRepository(User)
            .update({ id: 1 }, { refreshUserSecret: originalSecret });
        });

        it('should return unauthorized', async () => {
          const res = await request(app.getHttpServer())
            .get('/auth/me')
            .set(
              'Cookie',
              `${expiredAccessTokenCookie}; ${validRefreshTokenCookie}`,
            );

          expect(res.status).toBe(401);
          expect(res.body.message).toBe('No autorizado');
          expect(res.header['set-cookie']).toBeUndefined();
        });
      });
    });
  });

  describe('register', () => {
    const validRegistrationToBeSaved = (
      modifiedUserProps?: DeepPartial<RegisterDto>,
    ) => ({
      email: 'user100@example.com',
      firstName: 'Carlos',
      lastName: 'Kazan',
      password: 'Password#54',
      ...modifiedUserProps,
    });
    const validRegistrationNotToBeSaved = (
      modifiedUserProps?: DeepPartial<RegisterDto>,
    ) => ({
      email: 'user70@example.com',
      firstName: 'Pedro',
      lastName: 'Koch',
      password: 'Password#54',
      ...modifiedUserProps,
    });
    describe('when supplied credentials are valid', () => {
      const registrationAttempt = validRegistrationToBeSaved();
      describe('and email verification is correctly handled by first email sender', () => {
        beforeEach(() => {
          emailSendersMock[0].sendMail.mockReturnValue({});
        });
        it('should save a new user and return an auth token', async () => {
          const res = await request(app.getHttpServer())
            .post('/auth/register')
            .send(registrationAttempt);

          const emailQueue = app.get<Queue>(getQueueToken('emails'));

          await emailQueue.whenCurrentJobsFinished();
          expect(emailSendersMock[0].sendMail).toHaveBeenCalledTimes(1);
          expect(emailSendersMock[0].sendMail).toHaveBeenCalledWith(
            expect.objectContaining({
              to: [
                {
                  email: registrationAttempt.email,
                  name: `${registrationAttempt.firstName} ${registrationAttempt.lastName}`,
                },
              ],
              subject: 'Por favor confirma tu correo electrónico',
              text: expect.not.stringContaining('link="undefined"'),
              html: expect.not.stringContaining('href="undefined"'),
            } as Partial<EmailMessage>),
          );
          expect(emailSendersMock[1].sendMail).toHaveBeenCalledTimes(0);

          expect(res.status).toBe(201);
          expect(res.body.email).toBe(registrationAttempt.email);
          expect(res.body.id).toBeDefined();
          expect(res.body.user).toBe(
            `${registrationAttempt.firstName} ${registrationAttempt.lastName}`,
          );
          expect(res.body.password).not.toBeDefined();

          const accessTokenCookie = setCookieParser.parse(
            res.header['set-cookie'][0],
          )[0];

          expect(accessTokenCookie.value).toMatch(/Bearer\s\w+/gm);
          expect(accessTokenCookie.httpOnly).toBe(true);
          expect(accessTokenCookie.sameSite).toBe('None');

          const insertedUser = await conn
            .getRepository(User)
            .findOne({ where: { email: registrationAttempt.email } });
          expect(insertedUser).toBeDefined();
          expect(insertedUser.email).toBe(registrationAttempt.email);
          expect(insertedUser.firstName).toBe(registrationAttempt.firstName);
        });
      });
      describe('and email verification is incorrectly handled by first email sender', () => {
        beforeEach(() => {
          emailSendersMock[0].sendMail.mockRejectedValue({});
        });
        it('should save a new user and return an auth token, while relying on second email sender for email verification', async () => {
          const res = await request(app.getHttpServer())
            .post('/auth/register')
            .send(registrationAttempt);

          const emailQueue = app.get<Queue>(getQueueToken('emails'));

          await emailQueue.whenCurrentJobsFinished();
          expect(emailSendersMock[0].sendMail).toHaveBeenCalledTimes(1);
          expect(emailSendersMock[1].sendMail).toHaveBeenCalledTimes(0);

          expect(res.status).toBe(201);
          expect(res.body.email).toBe(registrationAttempt.email);
          expect(res.body.id).toBeDefined();
          expect(res.body.user).toBe(
            `${registrationAttempt.firstName} ${registrationAttempt.lastName}`,
          );
          expect(res.body.password).not.toBeDefined();

          const accessTokenCookie = setCookieParser.parse(
            res.header['set-cookie'][0],
          )[0];

          expect(accessTokenCookie.value).toMatch(/Bearer\s\w+/gm);
          expect(accessTokenCookie.httpOnly).toBe(true);
          expect(accessTokenCookie.sameSite).toBe('None');

          const insertedUser = await conn
            .getRepository(User)
            .findOne({ where: { email: registrationAttempt.email } });
          expect(insertedUser).toBeDefined();
          expect(insertedUser.email).toBe(registrationAttempt.email);
          expect(insertedUser.firstName).toBe(registrationAttempt.firstName);
        });
      });

      afterEach(async () => {
        await conn
          .getRepository(User)
          .delete({ email: registrationAttempt.email });
      });
    });
    describe('when supplied email, firstName and lastName are not valid', () => {
      it('should return a validation error result (bad request)', async () => {
        const registrationAttempt = validRegistrationNotToBeSaved({
          email: 'userexample.com',
          firstName: 'C',
          lastName: 'K',
        });
        await request(app.getHttpServer())
          .post('/auth/register')
          .send(registrationAttempt)
          .then(async (res) => {
            expect(res.status).toBe(400);
            expect(res.body.message).toContain('email must be an email');
            expect(res.body.message).toContain(
              'firstName must be longer than or equal to 2 characters',
            );
            expect(res.body.message).toContain(
              'lastName must be longer than or equal to 2 characters',
            );
            expect(res.body.accessToken).not.toBeDefined();

            const insertedUser = await conn
              .getRepository(User)
              .findOne({ where: { email: registrationAttempt.email } });
            expect(insertedUser).toBeNull();
          });
      });
    });

    describe('when supplied password lacks ', () => {
      describe('uppercase characters, numbers and symbols and is less than 8 character long', () => {
        it('should return a validation error result (bad request)', async () => {
          const registrationAttempt = validRegistrationNotToBeSaved({
            password: 'pass',
          });
          await request(app.getHttpServer())
            .post('/auth/register')
            .send(registrationAttempt)
            .then(async (res) => {
              expect(res.status).toBe(400);
              expect(res.body.message).toContain(
                'La clave debe cumplir al menos 4 de las 5 pautas contiguas:Tiene al menos 8 caracteres, Incluye un número, Incluye una letra minúscula, Incluye una letra mayúscula, Incluye un símbolo especial',
              );
              expect(res.body.accessToken).not.toBeDefined();

              const insertedUser = await conn
                .getRepository(User)
                .findOne({ where: { email: registrationAttempt.email } });
              expect(insertedUser).toBeNull();
            });
        });
      });

      describe('numbers and symbols', () => {
        it('should return a validation error result (bad request)', async () => {
          const registrationAttempt = validRegistrationNotToBeSaved({
            password: 'Password',
          });
          await request(app.getHttpServer())
            .post('/auth/register')
            .send(registrationAttempt)
            .then(async (res) => {
              expect(res.status).toBe(400);
              expect(res.body.message[0]).toBe(
                'La clave debe cumplir al menos 4 de las 5 pautas contiguas:Tiene al menos 8 caracteres, Incluye un número, Incluye una letra minúscula, Incluye una letra mayúscula, Incluye un símbolo especial',
              );
              expect(res.body.accessToken).not.toBeDefined();

              const insertedUser = await conn
                .getRepository(User)
                .findOne({ where: { email: registrationAttempt.email } });
              expect(insertedUser).toBeNull();
            });
        });
      });
      describe('symbols and email is invalid', () => {
        it('should return a validation error result (bad request)', async () => {
          const registrationAttempt = validRegistrationNotToBeSaved({
            email: 'notAnEmail@.com',
            password: 'Password87',
          });
          await request(app.getHttpServer())
            .post('/auth/register')
            .send(registrationAttempt)
            .then(async (res) => {
              expect(res.status).toBe(400);
              expect(res.body.message).toContain('email must be an email');
              expect(res.body.accessToken).not.toBeDefined();

              const insertedUser = await conn
                .getRepository(User)
                .findOne({ where: { email: registrationAttempt.email } });
              expect(insertedUser).toBeNull();
            });
        });
      });
    });

    describe('when that email is already taken', () => {
      it('should return bad request', async () => {
        const registrationAttempt = validRegistrationToBeSaved({
          email: 'user1@example.com',
        });
        await request(app.getHttpServer())
          .post('/auth/register')
          .send(registrationAttempt)
          .then(async (res) => {
            expect(res.status).toBe(400);
            expect(res.body.message).toBe('user1@example.com ya esta en uso');
            expect(res.body.accessToken).not.toBeDefined();

            const usersInDbWithThatEmail = await conn
              .getRepository(User)
              .count({ where: { email: registrationAttempt.email } });
            expect(usersInDbWithThatEmail).toBe(1);
          });
      });
    });
  });

  describe('verify email', () => {
    let accessTokenCookie: string;
    let refreshTokenCookie: string;
    let notVerifiedUser: User;
    beforeEach(async () => {
      const email = 'user16@example.com';
      const userWithoutEmailVerified = await conn
        .getRepository(User)
        .findOne({ where: { email: email, isEmailVerified: false } });
      if (!userWithoutEmailVerified)
        throw new Error('User has already verified its email');
      notVerifiedUser = userWithoutEmailVerified;

      const res = await request(app.getHttpServer()).post('/auth/login').send({
        email: email,
        password: 'Password_16',
      });

      accessTokenCookie = res.header['set-cookie'][0];
      refreshTokenCookie = res.header['set-cookie'][1];
    });
    describe('when a valid email verification token is provided', () => {
      it('should set isEmailVerified to true', async () => {
        const verificationEmailTokenService = app.get(
          VerificationMessagesService,
        );
        const verificationTokenInUrl = await verificationEmailTokenService
          .generateVerifyEmailUrl(notVerifiedUser)
          .then((url) => url.split('token=')[1]);

        const res = await request(app.getHttpServer())
          .post('/auth/verify-email')
          .set('Cookie', `${accessTokenCookie}; ${refreshTokenCookie}`)
          .send({ verificationToken: verificationTokenInUrl });

        expect(res.status).toBe(200);

        const user = await conn
          .getRepository(User)
          .findOne({ where: { id: notVerifiedUser.id } });
        expect(user.isEmailVerified).toBe(true);
      });
      it('should keep the session id of the refresh token', async () => {
        const verificationEmailTokenService = app.get(
          VerificationMessagesService,
        );
        const verificationTokenInUrl = await verificationEmailTokenService
          .generateVerifyEmailUrl(notVerifiedUser)
          .then((url) => url.split('token=')[1]);
        const sessionIdOf = (cookie: string) =>
          JSON.parse(
            Buffer.from(
              decodeURIComponent(cookie.split('=')[1]).split('.')[1],
              'base64url',
            ).toString(),
          ).jti;

        const res = await request(app.getHttpServer())
          .post('/auth/verify-email')
          .set('Cookie', `${accessTokenCookie}; ${refreshTokenCookie}`)
          .send({ verificationToken: verificationTokenInUrl });

        expect(res.status).toBe(200);
        const newRefreshCookie = setCookieParser
          .parse(res.header['set-cookie'])
          .find((cookie) => cookie.name === 'refreshToken');
        expect(sessionIdOf(`refreshToken=${newRefreshCookie.value}`)).toBe(
          sessionIdOf(refreshTokenCookie),
        );
      });
      afterEach(async () => {
        await conn
          .getRepository(User)
          .update(notVerifiedUser.id, { isEmailVerified: false });
      });
    });
    describe('when the user was deleted after logging in (the access token is still valid)', () => {
      beforeEach(async () => {
        await conn.getRepository(User).softDelete({ id: notVerifiedUser.id });
      });
      afterEach(async () => {
        await conn.getRepository(User).restore({ id: notVerifiedUser.id });
      });

      it('should return unauthorized, not a server error', async () => {
        const verificationEmailTokenService = app.get(
          VerificationMessagesService,
        );
        const verificationTokenInUrl = await verificationEmailTokenService
          .generateVerifyEmailUrl(notVerifiedUser)
          .then((url) => url.split('token=')[1]);

        const res = await request(app.getHttpServer())
          .post('/auth/verify-email')
          .set('Cookie', `${accessTokenCookie}; ${refreshTokenCookie}`)
          .send({ verificationToken: verificationTokenInUrl });

        expect(res.status).toBe(401);
        expect(res.body.message).toBe('No autorizado');

        const user = await conn.getRepository(User).findOne({
          where: { id: notVerifiedUser.id },
          withDeleted: true,
        });
        expect(user.isEmailVerified).toBe(false);
      });
    });
    describe('when an invalid email verification token is provided', () => {
      describe("since it isn't a jwt string", () => {
        it('should return BadRequest (verificationToken must be a jwt string)', async () => {
          const res = await request(app.getHttpServer())
            .post('/auth/verify-email')
            .set('Cookie', `${accessTokenCookie}; ${refreshTokenCookie}`)
            .send({
              verificationToken:
                'hkjhqehiewhqnkj//kdasssssssowqheiuoqwh.qewehqio',
            });

          expect(res.status).toBe(400);
          expect(res.body.message[0]).toBe(
            'verificationToken must be a jwt string',
          );
        });
      });
      describe("since the user didn't visit this endpoint on time, so the verification token in url expired", () => {
        beforeEach(() => {
          tokenExpirationTimesTesting.set({
            emailVerificationToken: {
              value: 0,
              dimension: 'seconds',
            },
          });
        });
        it('should return Unauthorized', async () => {
          const verificationEmailTokenService = app.get(
            VerificationMessagesService,
          );
          const verificationTokenInUrl = await verificationEmailTokenService
            .generateVerifyEmailUrl(notVerifiedUser)
            .then((url) => url.split('token=')[1]);

          const res = await request(app.getHttpServer())
            .post('/auth/verify-email')
            .set('Cookie', `${accessTokenCookie}; ${refreshTokenCookie}`)
            .send({
              verificationToken: verificationTokenInUrl,
            });

          expect(res.status).toBe(401);
          expect(res.body.message).toBe('No autorizado');
        });
        afterEach(() => {
          tokenExpirationTimesTesting.restore();
        });
      });
      afterEach(async () => {
        const user = await conn
          .getRepository(User)
          .findOne({ where: { id: notVerifiedUser.id } });
        expect(user.isEmailVerified).toBe(false);
      });
    });
  });

  describe('forgot password', () => {
    describe('when email address is valid and has been verified', () => {
      beforeEach(() => {
        emailSendersMock[0].sendMail.mockResolvedValue({});
      });
      it('should return OK and send a forgot password email', async () => {
        const res = await request(app.getHttpServer())
          .post('/auth/forgot-password')
          .send({
            email: 'user1@example.com',
          });

        const emailQueue = app.get<Queue>(getQueueToken('emails'));

        await emailQueue.whenCurrentJobsFinished();
        expect(emailSendersMock[0].sendMail).toHaveBeenCalledTimes(1);
        expect(emailSendersMock[1].sendMail).toHaveBeenCalledTimes(0);

        expect(res.status).toBe(200);
      });
    });
    describe('when email address is invalid', () => {
      it.each(['user16example.com', '@example.com'])(
        'should return BadRequest',
        async (email: string) => {
          const res = await request(app.getHttpServer())
            .post('/auth/forgot-password')
            .send({
              email: email,
            });

          expect(res.status).toBe(400);
          expect(res.body.message).toEqual(['email must be an email']);
        },
      );
    });
    describe('when the email address is not associated with a personal user account', () => {
      it.each(['user70@example.com'])(
        'should return OK without sending an email',
        async (email: string) => {
          const res = await request(app.getHttpServer())
            .post('/auth/forgot-password')
            .send({
              email: email,
            });

          expect(res.status).toBe(200);
          for (const emailSenderMock of emailSendersMock) {
            expect(emailSenderMock.sendMail).not.toHaveBeenCalled();
          }
        },
      );
    });
  });

  describe('throttling', () => {
    it.each([
      { route: '/auth/login', limit: authThrottle.login.limit },
      { route: '/auth/register', limit: authThrottle.register.limit },
      {
        route: '/auth/forgot-password',
        limit: authThrottle.forgotPassword.limit,
      },
      {
        route: '/auth/reset-password',
        limit: authThrottle.resetPassword.limit,
      },
    ])(
      '$route allows its limit and rejects the next request',
      async ({ route, limit }) => {
        for (let attempt = 1; attempt <= limit; attempt++) {
          const res = await request(app.getHttpServer()).post(route).send({});
          expect(res.status).not.toBe(429);
        }

        const res = await request(app.getHttpServer()).post(route).send({});
        expect(res.status).toBe(429);
        expect(res.body.message).toBe(throttledMessage);
      },
    );
  });

  describe('reset password', () => {
    const verifiedUserEmail = 'user1@example.com';
    const oldPassword = 'Password_1';
    let verifiedUser: User;
    let expiredAccessTokenBeforeReset: string;
    let validRefreshTokenBeforeReset: string;
    beforeEach(async () => {
      verifiedUser = await conn
        .getRepository(User)
        .findOne({ where: { email: verifiedUserEmail } });

      tokenExpirationTimesTesting.set({
        accessToken: { value: 0, dimension: 'seconds' },
      });

      const loginBeforeReset = await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          email: verifiedUserEmail,
          password: oldPassword,
        } as LoginDto);
      expect(loginBeforeReset.status).toBe(200);

      expiredAccessTokenBeforeReset = loginBeforeReset.header['set-cookie'][0];
      validRefreshTokenBeforeReset = loginBeforeReset.header['set-cookie'][1];

      tokenExpirationTimesTesting.restore();
    });
    describe('when email address is valid and has been verified', () => {
      describe('and is equal to the email address stored in verification token', () => {
        it('should return OK and update password', async () => {
          const verificationEmailTokenService = app.get(
            VerificationMessagesService,
          );
          const verificationTokenInUrl = await verificationEmailTokenService
            .generateForgetPasswordUrl(verifiedUser)
            .then((url) => url.split('token=')[1]);

          const newPassword = 'Password_14';
          const res = await request(app.getHttpServer())
            .post('/auth/reset-password')
            .send({
              email: verifiedUserEmail,
              password: newPassword,
              verificationToken: verificationTokenInUrl,
            });

          expect(res.status).toBe(200);

          const verifiedUserWithNewPassword = await conn
            .getRepository(User)
            .findOne({ where: { email: verifiedUserEmail } });

          expect(verifiedUserWithNewPassword.password).not.toBe(
            verifiedUser.password,
          );
          expect(verifiedUserWithNewPassword.refreshUserSecret).not.toBe(
            verifiedUser.refreshUserSecret,
          );

          const loginWithOldPassword = await request(app.getHttpServer())
            .post('/auth/login')
            .send({
              email: verifiedUserEmail,
              password: oldPassword,
            } as LoginDto);
          expect(loginWithOldPassword.status).toBe(401);

          const emailVerificationTokenInUrl =
            await verificationEmailTokenService
              .generateVerifyEmailUrl(verifiedUser)
              .then((url) => url.split('token=')[1]);

          const attemptRestrictedAction = await request(app.getHttpServer())
            .post('/auth/verify-email')
            .send({ verificationToken: emailVerificationTokenInUrl })
            .set(
              'Cookie',
              `${expiredAccessTokenBeforeReset}; ${validRefreshTokenBeforeReset}`,
            );
          expect(attemptRestrictedAction.status).toBe(401);

          const loginWithNewPassword = await request(app.getHttpServer())
            .post('/auth/login')
            .send({
              email: verifiedUserEmail,
              password: newPassword,
            } as LoginDto);
          expect(loginWithNewPassword.status).toBe(200);
        });
        afterEach(async () => {
          await conn
            .getRepository(User)
            .update(verifiedUser.id, { password: verifiedUser.password });
        });
      });

      describe('but verification token is expired', () => {
        beforeEach(() => {
          tokenExpirationTimesTesting.set({
            emailVerificationToken: {
              value: 0,
              dimension: 'seconds',
            },
          });
        });
        it('should return Unauthorized', async () => {
          const verificationEmailTokenService = app.get(
            VerificationMessagesService,
          );
          const verificationTokenInUrl = await verificationEmailTokenService
            .generateForgetPasswordUrl({
              ...verifiedUser,
              email: 'other@example.com',
            })
            .then((url) => url.split('token=')[1]);

          const res = await request(app.getHttpServer())
            .post('/auth/reset-password')
            .send({
              email: verifiedUserEmail,
              password: 'Password_14',
              verificationToken: verificationTokenInUrl,
            });

          expect(res.status).toBe(401);
          expect(res.body.message).toBe('No autorizado');
        });
        afterEach(() => {
          tokenExpirationTimesTesting.restore();
        });
      });
    });

    describe('when password is invalid', () => {
      it('should return BadRequest', async () => {
        const res = await request(app.getHttpServer())
          .post('/auth/reset-password')
          .send({
            password: 'Password87',
            verificationToken: 'asasoheqjleqlhkjqelkhjHOJkljh',
          });

        expect(res.status).toBe(400);
        expect(res.body.message).toContain(
          'verificationToken must be a jwt string',
        );
      });
    });
    describe('when embedded email address in jwt token is either not a verified email or is not associated with a personal user account', () => {
      it('should return BadRequest', async () => {
        const verificationEmailTokenService = app.get(
          VerificationMessagesService,
        );
        const verificationTokenInUrl = await verificationEmailTokenService
          .generateForgetPasswordUrl({
            ...verifiedUser,
            email: 'other@example.com',
          })
          .then((url) => url.split('token=')[1]);

        const res = await request(app.getHttpServer())
          .post('/auth/reset-password')
          .send({
            password: 'Password_14',
            verificationToken: verificationTokenInUrl,
          } as ResetPasswordDto);

        expect(res.status).toBe(400);
        expect(res.body.message).toBe(
          'Esa dirección de correo electrónico no está asociada a una cuenta registrada',
        );
      });
    });
  });
});
