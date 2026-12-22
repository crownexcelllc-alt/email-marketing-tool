import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { SettingsModule } from '../settings/settings.module';
import { TemplateImagesModule } from '../template-images/template-images.module';
import { UsersModule } from '../users/users.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import { AdminBusinessesController } from './admin-businesses.controller';
import { AdminBusinessesService } from './admin-businesses.service';
import { AdminUsersController } from './admin-users.controller';
import { AdminUsersService } from './admin-users.service';

@Module({
  imports: [AuthModule, SettingsModule, TemplateImagesModule, UsersModule, WorkspacesModule],
  controllers: [AdminUsersController, AdminBusinessesController],
  providers: [AdminUsersService, AdminBusinessesService],
})
export class AdminModule {}
