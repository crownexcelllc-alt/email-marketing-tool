import { Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import { AuthUser } from '../../common/types/auth-user.type';
import { AuthService } from '../auth/auth.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AdminBusinessesService } from './admin-businesses.service';
import { SuperAdminGuard } from './guards/super-admin.guard';
import {
  AdminBusinessDetailsResponse,
  AdminBusinessSummaryResponse,
} from './types/admin-business.response';

@Controller('admin/businesses')
@UseGuards(JwtAuthGuard, SuperAdminGuard)
export class AdminBusinessesController {
  constructor(
    private readonly adminBusinessesService: AdminBusinessesService,
    private readonly authService: AuthService,
  ) {}

  @Get()
  listBusinesses(): Promise<AdminBusinessSummaryResponse[]> {
    return this.adminBusinessesService.listBusinesses();
  }

  @Get(':id')
  getBusiness(@Param('id', ParseObjectIdPipe) id: string): Promise<AdminBusinessDetailsResponse> {
    return this.adminBusinessesService.getBusiness(id);
  }

  @Post(':id/session')
  startBusinessSession(
    @Param('id', ParseObjectIdPipe) id: string,
    @CurrentUser() authUser: AuthUser,
  ) {
    return this.authService.startSuperAdminWorkspaceSession(authUser, id);
  }

  @Post(':businessId/users/:userId/session')
  startBusinessUserSession(
    @Param('businessId', ParseObjectIdPipe) businessId: string,
    @Param('userId', ParseObjectIdPipe) userId: string,
    @CurrentUser() authUser: AuthUser,
  ) {
    return this.authService.startSuperAdminUserSession(authUser, businessId, userId);
  }
}
