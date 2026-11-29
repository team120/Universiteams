import { User } from '../user/user.entity';
import { SecretsVaultKeys } from '../utils/secrets';
import { CurrentUserDto } from './dtos/current-user.dto';
import { GeneralTokenDecoded, GeneralTokenPayload } from './dtos/token';
import * as jwt from 'jsonwebtoken';
import { ConfigService } from '@nestjs/config';
import { EntityMapperService } from '../utils/serialization/entity-mapper.service';
import { Response } from 'express';
import { add } from 'date-fns';
import { Injectable } from '@nestjs/common';
import { v4 as uuid } from 'uuid';
import { Unauthorized } from '../utils/exceptions/exceptions';
import { PinoLogger } from 'nestjs-pino';
import {
  AcceptedTokens,
  TokenExpirationTimes,
} from '../utils/token-expiration/token-expiration-times';
import { CookieSettings, parseCookieSettings } from './cookie-settings';

@Injectable()
export class TokenService {
  private readonly cookieSettings: CookieSettings;

  constructor(
    private readonly entityMapper: EntityMapperService,
    private readonly configService: ConfigService,
    private readonly tokenExpirationTimes: TokenExpirationTimes,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(TokenService.name);
    this.cookieSettings = parseCookieSettings(
      this.configService.get(SecretsVaultKeys.SAME_SITE_POLICY),
      this.configService.get(SecretsVaultKeys.SECURE_COOKIE),
    );
  }

  // Every login starts a session; renewals keep its id so logout can end just that one
  generateTokens(user: User, sessionId: string = uuid()) {
    const tokenPayload: GeneralTokenPayload = {
      id: user.id,
      user: `${user.firstName} ${user.lastName}`,
      email: user.email,
      isEmailVerified: user.isEmailVerified,
      systemRole: user.systemRole,
    };
    return this.entityMapper.mapValue(CurrentUserDto, {
      ...tokenPayload,
      accessToken: `Bearer ${jwt.sign(
        tokenPayload,
        this.configService.get(SecretsVaultKeys.ACCESS_TOKEN),
        {
          expiresIn: this.tokenExpirationTimes.getTokenExpirationShortVersion(
            AcceptedTokens.AccessToken,
          ),
        },
      )}`,
      refreshToken: `Bearer ${jwt.sign(
        tokenPayload,
        this.configService.get(SecretsVaultKeys.REFRESH_TOKEN) +
          user.refreshUserSecret,
        {
          expiresIn: this.tokenExpirationTimes.getTokenExpirationShortVersion(
            AcceptedTokens.RefreshToken,
          ),
          jwtid: sessionId,
        },
      )}`,
    });
  }

  checkAccessToken(accessToken: string): {
    decodedToken: GeneralTokenDecoded;
    isValid: boolean;
  } {
    try {
      const token = this.entityMapper.mapValue(
        GeneralTokenDecoded,
        jwt.verify(
          accessToken,
          this.configService.get(SecretsVaultKeys.ACCESS_TOKEN),
        ),
      );
      return {
        decodedToken: token,
        isValid: true,
      };
    } catch (err) {
      this.logger.error(err);

      if (!(err instanceof jwt.TokenExpiredError))
        throw new Unauthorized('Token de acceso inválido');

      const token = this.entityMapper.mapValue(
        GeneralTokenDecoded,
        jwt.decode(
          accessToken,
          this.configService.get(SecretsVaultKeys.ACCESS_TOKEN),
        ),
      );
      return {
        decodedToken: token,
        isValid: false,
      };
    }
  }

  decodeToken(token: string): GeneralTokenDecoded {
    return this.entityMapper.mapValue(GeneralTokenDecoded, jwt.decode(token));
  }

  checkRefreshToken(
    refreshToken: string,
    refreshUserSecret: string,
  ): {
    isValid: boolean;
    errorMessage?: string;
    sessionId?: string;
    expiresAt?: Date;
  } {
    try {
      const payload = jwt.verify(
        refreshToken,
        this.configService.get(SecretsVaultKeys.REFRESH_TOKEN) +
          refreshUserSecret,
      ) as jwt.JwtPayload;

      return {
        isValid: true,
        sessionId: payload.jti,
        expiresAt: payload.exp ? new Date(payload.exp * 1000) : undefined,
      };
    } catch (err) {
      this.logger.error(err);
      return {
        isValid: false,
        errorMessage: 'El refresh token no es válido',
      };
    }
  }

  appendTokenCookies(response: Response, currentUser: CurrentUserDto) {
    response.cookie('accessToken', currentUser.accessToken, {
      expires: add(
        new Date(),
        this.tokenExpirationTimes.getTokenExpirationInDurationFormat(
          AcceptedTokens.AccessToken,
        ),
      ),
      httpOnly: true,
      sameSite: this.cookieSettings.sameSite,
      secure: this.cookieSettings.secure,
    });
    response.cookie('refreshToken', currentUser.refreshToken, {
      expires: add(
        new Date(),
        this.tokenExpirationTimes.getTokenExpirationInDurationFormat(
          AcceptedTokens.RefreshToken,
        ),
      ),
      httpOnly: true,
      sameSite: this.cookieSettings.sameSite,
      secure: this.cookieSettings.secure,
    });
  }

  clearTokenCookies(response: Response) {
    // Browsers only delete a cookie when the attributes match how it was set
    const options = {
      httpOnly: true,
      sameSite: this.cookieSettings.sameSite,
      secure: this.cookieSettings.secure,
    };
    response.clearCookie('accessToken', options);
    response.clearCookie('refreshToken', options);
  }
}
