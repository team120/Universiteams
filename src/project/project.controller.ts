import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { IsEmailVerifiedGuard } from '../auth/is-email-verified.guard';
import { RequestWithUser } from '../utils/request-with-user';
import { AppValidationPipe } from '../utils/validation.pipe';
import { ProjectFindDto } from './dtos/project.find.dto';
import { ProjectInListDto, ProjectsResult } from './dtos/project.show.dto';
import { ProjectService } from './project.service';
import { SetCurrentUserInterceptor } from '../auth/current-user.interceptor';
import { EnrollmentRequestDto } from '../enrollment/dtos/enrollment-request.dto';
import { UnenrollDto } from '../enrollment/dtos/unenroll.dto';
import { EnrollmentChangeRole } from '../enrollment/dtos/enrollment-change-role';
import { ProjectCreateDto } from './dtos/project.create.dto';
import { ProjectUpdateDto } from './dtos/project.update.dto';
import { IsAdminGuard } from '../auth/is.admin.guard';

@ApiTags('projects')
@Controller('projects')
export class ProjectController {
  constructor(private projectService: ProjectService) {}

  @UseInterceptors(SetCurrentUserInterceptor)
  @Get()
  async get(
    @Req() request: RequestWithUser,
    @Query(AppValidationPipe) findOptions: ProjectFindDto,
  ): Promise<ProjectsResult> {
    return this.projectService.find(findOptions, request.currentUser);
  }

  @UseGuards(...IsAdminGuard)
  @ApiCookieAuth()
  @Get('softDeleted')
  async getSoftDeleted(): Promise<ProjectInListDto[]> {
    return this.projectService.findSoftDeleted();
  }

  @UseInterceptors(SetCurrentUserInterceptor)
  @Get(':id')
  async getOne(
    @Req() request: RequestWithUser,
    @Param('id', ParseIntPipe) projectId: number,
  ) {
    return this.projectService.findOne(projectId, request.currentUser);
  }

  @UseGuards(...IsEmailVerifiedGuard)
  @ApiCookieAuth()
  @Post()
  async create(
    @Body(AppValidationPipe) project: ProjectCreateDto,
    @Req() request: RequestWithUser,
  ) {
    return this.projectService.create(project, request.currentUser);
  }

  @UseGuards(...IsEmailVerifiedGuard)
  @ApiCookieAuth()
  @Delete(':id')
  async delete(
    @Param('id', ParseIntPipe) id: number,
    @Req() request: RequestWithUser,
  ) {
    return this.projectService.delete(id, request.currentUser);
  }

  @UseGuards(...IsEmailVerifiedGuard)
  @ApiCookieAuth()
  @Put(':id')
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body(AppValidationPipe) project: ProjectUpdateDto,
    @Req() request: RequestWithUser,
  ) {
    return this.projectService.update(id, project, request.currentUser);
  }

  @UseGuards(...IsEmailVerifiedGuard)
  @ApiCookieAuth()
  @Post(':id/favorite')
  async favorite(
    @Req() request: RequestWithUser,
    @Param('id', ParseIntPipe) id: number,
  ) {
    await this.projectService.favorite(id, request.currentUser);
  }

  @UseGuards(...IsEmailVerifiedGuard)
  @ApiCookieAuth()
  @Delete(':id/favorite')
  async unfavorite(
    @Req() request: RequestWithUser,
    @Param('id', ParseIntPipe) id: number,
  ) {
    await this.projectService.unfavorite(id, request.currentUser);
  }

  @UseGuards(...IsEmailVerifiedGuard)
  @ApiCookieAuth()
  @Post(':id/enroll-request')
  async enroll(
    @Req() request: RequestWithUser,
    @Param('id', ParseIntPipe) id: number,
    @Body(AppValidationPipe) enrollmentRequest: EnrollmentRequestDto,
  ) {
    await this.projectService.requestEnroll(
      id,
      request.currentUser,
      enrollmentRequest,
    );
  }

  @UseGuards(...IsEmailVerifiedGuard)
  @ApiCookieAuth()
  @Put(':id/enroll-request')
  async updateEnrollRequest(
    @Req() request: RequestWithUser,
    @Param('id', ParseIntPipe) id: number,
    @Body(AppValidationPipe) enrollmentRequest: EnrollmentRequestDto,
  ) {
    await this.projectService.updateEnrollRequest(
      id,
      request.currentUser,
      enrollmentRequest,
    );
  }

  @UseGuards(...IsEmailVerifiedGuard)
  @ApiCookieAuth()
  @Get(':id/enroll-requests')
  async getEnrollRequests(
    @Req() request: RequestWithUser,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.projectService.getEnrollRequests(id, request.currentUser);
  }

  @UseGuards(...IsEmailVerifiedGuard)
  @ApiCookieAuth()
  @Delete(':id/enroll-request')
  async cancelEnrollRequest(
    @Req() request: RequestWithUser,
    @Param('id', ParseIntPipe) id: number,
  ) {
    await this.projectService.cancelEnrollRequest(id, request.currentUser);
  }

  @UseGuards(...IsEmailVerifiedGuard)
  @ApiCookieAuth()
  @Put(':id/enrollment/unenroll')
  async unenroll(
    @Req() request: RequestWithUser,
    @Param('id', ParseIntPipe) id: number,
    @Body(AppValidationPipe) unenrollOptions: UnenrollDto,
  ) {
    await this.projectService.unenroll(
      id,
      request.currentUser,
      unenrollOptions,
    );
  }

  @UseGuards(...IsEmailVerifiedGuard)
  @ApiCookieAuth()
  @Delete(':id/enrollment')
  async ackKick(
    @Req() request: RequestWithUser,
    @Param('id', ParseIntPipe) id: number,
  ) {
    await this.projectService.ackKick(id, request.currentUser);
  }

  @UseGuards(...IsEmailVerifiedGuard)
  @ApiCookieAuth()
  @Put(':id/enroll-requests/:userId/approve')
  async approveEnrollRequest(
    @Req() request: RequestWithUser,
    @Param('id', ParseIntPipe) id: number,
    @Param('userId', ParseIntPipe) userId: number,
    @Body(AppValidationPipe) enrollRequestAdminDto: EnrollmentRequestDto,
  ) {
    await this.projectService.manageEnrollRequest(
      id,
      userId,
      request.currentUser,
      enrollRequestAdminDto,
      'approve',
    );
  }

  @UseGuards(...IsEmailVerifiedGuard)
  @ApiCookieAuth()
  @Put(':id/enroll-requests/:userId/reject')
  async rejectEnrollRequest(
    @Req() request: RequestWithUser,
    @Param('id', ParseIntPipe) id: number,
    @Param('userId', ParseIntPipe) userId: number,
    @Body(AppValidationPipe) enrollRequestAdminDto: EnrollmentRequestDto,
  ) {
    await this.projectService.manageEnrollRequest(
      id,
      userId,
      request.currentUser,
      enrollRequestAdminDto,
      'reject',
    );
  }

  @UseGuards(...IsEmailVerifiedGuard)
  @ApiCookieAuth()
  @Put(':id/invitation/accept')
  async acceptEnrollInvitation(
    @Req() request: RequestWithUser,
    @Param('id', ParseIntPipe) id: number,
    @Body(AppValidationPipe) invitationAnswer: EnrollmentRequestDto,
  ) {
    await this.projectService.manageEnrollInvitation(
      id,
      request.currentUser,
      invitationAnswer,
      'accept',
    );
  }

  @UseGuards(...IsEmailVerifiedGuard)
  @ApiCookieAuth()
  @Put(':id/invitation/decline')
  async declineEnrollInvitation(
    @Req() request: RequestWithUser,
    @Param('id', ParseIntPipe) id: number,
    @Body(AppValidationPipe) invitationAnswer: EnrollmentRequestDto,
  ) {
    await this.projectService.manageEnrollInvitation(
      id,
      request.currentUser,
      invitationAnswer,
      'decline',
    );
  }

  @UseGuards(...IsEmailVerifiedGuard)
  @ApiCookieAuth()
  @Get(':id/invitations')
  async getEnrollInvitations(
    @Req() request: RequestWithUser,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.projectService.getEnrollInvitations(id, request.currentUser);
  }

  @UseGuards(...IsEmailVerifiedGuard)
  @ApiCookieAuth()
  @Post(':id/invitations/:userId')
  async createEnrollInvitation(
    @Req() request: RequestWithUser,
    @Param('id', ParseIntPipe) id: number,
    @Param('userId', ParseIntPipe) userId: number,
    @Body(AppValidationPipe) invitation: EnrollmentRequestDto,
  ) {
    await this.projectService.createEnrollInvitation(
      id,
      userId,
      request.currentUser,
      invitation,
    );
  }

  @UseGuards(...IsEmailVerifiedGuard)
  @ApiCookieAuth()
  @Put(':id/invitations/:userId')
  async updateEnrollInvitation(
    @Req() request: RequestWithUser,
    @Param('id', ParseIntPipe) id: number,
    @Param('userId', ParseIntPipe) userId: number,
    @Body(AppValidationPipe) invitation: EnrollmentRequestDto,
  ) {
    await this.projectService.updateEnrollInvitation(
      id,
      userId,
      request.currentUser,
      invitation,
    );
  }

  @UseGuards(...IsEmailVerifiedGuard)
  @ApiCookieAuth()
  @Delete(':id/invitations/:userId')
  async cancelEnrollInvitation(
    @Req() request: RequestWithUser,
    @Param('id', ParseIntPipe) id: number,
    @Param('userId', ParseIntPipe) userId: number,
  ) {
    await this.projectService.cancelEnrollInvitation(
      id,
      userId,
      request.currentUser,
    );
  }

  @UseGuards(...IsEmailVerifiedGuard)
  @ApiCookieAuth()
  @Put(':id/enrollments/:userId/kick')
  async kickUser(
    @Req() request: RequestWithUser,
    @Param('id', ParseIntPipe) id: number,
    @Param('userId', ParseIntPipe) userId: number,
    @Body(AppValidationPipe) enrollRequestAdminDto: EnrollmentRequestDto,
  ) {
    await this.projectService.kickUser(
      id,
      userId,
      request.currentUser,
      enrollRequestAdminDto,
    );
  }

  @UseGuards(...IsEmailVerifiedGuard)
  @ApiCookieAuth()
  @Put(':id/enrollments/:userId/change-role')
  async changeUserRole(
    @Req() request: RequestWithUser,
    @Param('id', ParseIntPipe) id: number,
    @Param('userId', ParseIntPipe) userId: number,
    @Body(AppValidationPipe) enrollRequestAdminDto: EnrollmentChangeRole,
  ) {
    await this.projectService.changeUserRole(
      id,
      userId,
      request.currentUser,
      enrollRequestAdminDto,
    );
  }
}
