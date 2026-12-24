import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { Public } from '../../common/decorators/public.decorator.js';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import { AuthService, type SignIn } from './auth.service.js';
import type { AuthResponseDto } from './dto/auth-response.dto.js';
import { loginDtoSchema, type LoginDto } from './dto/login.dto.js';
import { registerDtoSchema, type RegisterDto } from './dto/register.dto.js';
import { updateProfileDtoSchema, type UpdateProfileDto } from './dto/update-profile.dto.js';
import type { UserDto } from './dto/user.dto.js';
import { RefreshCookie, RefreshToken } from './utils/refresh-cookie.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly refreshCookie: RefreshCookie,
  ) {}

  @Public()
  @UseGuards(ThrottlerGuard)
  @Post('register')
  async register(
    @Body(new ZodValidationPipe(registerDtoSchema)) body: RegisterDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthResponseDto> {
    return this.respond(response, await this.auth.register(body));
  }

  @Public()
  @UseGuards(ThrottlerGuard)
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body(new ZodValidationPipe(loginDtoSchema)) body: LoginDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthResponseDto> {
    return this.respond(response, await this.auth.login(body));
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @RefreshToken() refreshToken: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthResponseDto> {
    return this.respond(response, await this.auth.refresh(refreshToken));
  }

  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @RefreshToken() refreshToken: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.auth.logout(refreshToken);
    this.refreshCookie.clear(response);
  }

  @Get('me')
  getProfile(@CurrentUser() userId: string): Promise<UserDto> {
    return this.auth.getProfile(userId);
  }

  @Patch('me')
  updateProfile(
    @CurrentUser() userId: string,
    @Body(new ZodValidationPipe(updateProfileDtoSchema)) body: UpdateProfileDto,
  ): Promise<UserDto> {
    return this.auth.updateProfile(userId, body);
  }

  private respond(response: Response, signIn: SignIn): AuthResponseDto {
    this.refreshCookie.set(response, signIn.refreshToken);
    return signIn.response;
  }
}
