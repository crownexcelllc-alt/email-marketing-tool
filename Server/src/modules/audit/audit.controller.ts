import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { SuperAdminGuard } from '../admin/guards/super-admin.guard';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ActivityLogListResponse, AuditService } from './audit.service';
import { ListActivityLogsDto } from './dto/list-activity-logs.dto';

/** Super Admin "Logs" page: everything that happened across the platform. */
@Controller('admin/logs')
@UseGuards(JwtAuthGuard, SuperAdminGuard)
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get()
  list(@Query() query: ListActivityLogsDto): Promise<ActivityLogListResponse> {
    return this.auditService.list(query);
  }
}
