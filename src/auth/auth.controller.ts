import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Put,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { RequestWithUser } from '../utils/request-with-user';
import { EntityMapperService } from '../utils/serialization/entity-mapper.service';
import { AppValidationPipe } from '../utils/validation.pipe';
import { AuthService } from './auth.service';
import {
  CurrentUserDto,
  CurrentUserWithoutTokens,
} from './dtos/current-user.dto';
import {
  ForgetPasswordDto,
  ResetPasswordDto,
} from './dtos/forget-password.dto';
import { LoginDto } from './dtos/login.dto';
import { RegisterDto } from './dtos/register.dto';
import { VerifyDto } from './dtos/verify.dto';
import { TokenService } from './token.service';
import { IsAuthService } from './is-auth.service';
import { ProfileInputDto } from './dtos/profile.dto';
import { IsAuthGuard } from './is-auth.guard';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { authThrottle } from './auth-throttle';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly tokenService: TokenService,
    private readonly isAuthService: IsAuthService,
    private readonly entityMapper: EntityMapperService,
  ) {}

  @ApiOkResponse({
    description:
      'Returns current user data in JSON format and sets an http-only same-site accessToken cookie',
  })
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: authThrottle.login })
  @Post('login')
  @HttpCode(200)
  async login(
    @Body(AppValidationPipe) loginDto: LoginDto,
    @Res() response: Response,
  ) {
    const loggedUser = await this.authService.login(loginDto);
    this.populateResponse(response, 200, loggedUser);
  }

  @UseGuards(IsAuthGuard)
  @ApiOkResponse({
    description: 'Returns current user data and clears the token cookies',
  })
  @Post('logout')
  @HttpCode(200)
  async logout(@Req() request: RequestWithUser, @Res() response: Response) {
    return this.authService.logout(
      request.currentUser,
      response,
      request.cookies?.['refreshToken']?.replace('Bearer ', ''),
    );
  }

  @ApiCreatedResponse({
    description:
      'Returns current user data in JSON format and sets an http-only same-site accessToken cookie',
  })
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: authThrottle.register })
  @Post('register')
  async register(
    @Body(AppValidationPipe) registerDto: RegisterDto,
    @Res() response: Response,
  ) {
    const registeredUser = await this.authService.register(registerDto);
    this.populateResponse(response, 201, registeredUser);
  }

  private populateResponse(
    response: Response<any, Record<string, any>>,
    statusCode: number,
    currentUser: CurrentUserDto,
  ) {
    this.tokenService.appendTokenCookies(response, currentUser);
    response
      .status(statusCode)
      .json(this.entityMapper.mapValue(CurrentUserWithoutTokens, currentUser));
  }

  @UseGuards(IsAuthGuard)
  @Post('verify-email')
  @HttpCode(200)
  async verifyEmail(
    @Body(AppValidationPipe) verifyDto: VerifyDto,
    @Req() request: RequestWithUser,
    @Res() response: Response,
  ) {
    const user = await this.authService.verifyEmail(
      verifyDto,
      request.currentUser,
    );

    // Keep the session id so a later logout also revokes the replaced cookie
    const refreshToken: string | undefined = request.cookies?.[
      'refreshToken'
    ]?.replace('Bearer ', '');
    const sessionId = refreshToken
      ? this.tokenService.checkRefreshToken(
          refreshToken,
          user.refreshUserSecret,
        ).sessionId
      : undefined;
    const currentUser = this.tokenService.generateTokens(user, sessionId);
    this.tokenService.appendTokenCookies(response, currentUser);
    response.status(200).json();
  }

  @ApiOkResponse({
    description: 'Sends a forget password email',
  })
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: authThrottle.forgotPassword })
  @Post('forgot-password')
  @HttpCode(200)
  async forgotPassword(
    @Body(AppValidationPipe) forgetPasswordDto: ForgetPasswordDto,
  ) {
    await this.authService.forgotPassword(forgetPasswordDto);
  }

  @ApiOkResponse({
    description:
      'Replaces password of the user embedded in email verification token with the provided one',
  })
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: authThrottle.resetPassword })
  @Post('reset-password')
  @HttpCode(200)
  async resetPassword(
    @Body(AppValidationPipe) resetPasswordDto: ResetPasswordDto,
  ) {
    await this.authService.resetPassword(resetPasswordDto);
  }

  @ApiOkResponse({
    description:
      'Returns the current user and its access token claims. Renews expired tokens with a valid refresh token cookie',
  })
  @Get('me')
  async getCurrentUser(
    @Req() request: RequestWithUser,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.isAuthService.getCurrentUserClaims(request, response);
  }

  @UseGuards(IsAuthGuard)
  @Get('profile')
  async getProfile(@Req() request: RequestWithUser) {
    return this.authService.getProfile(request.currentUser);
  }

  @UseGuards(IsAuthGuard)
  @Put('profile')
  async saveProfile(
    @Req() request: RequestWithUser,
    @Body() profileDto: ProfileInputDto,
  ) {
    return this.authService.saveProfile(request.currentUser, profileDto);
  }
}
