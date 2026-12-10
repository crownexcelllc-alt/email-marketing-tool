import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import { TeamController } from './team.controller';
import { TeamService } from './team.service';

@Module({
  imports: [UsersModule, WorkspacesModule],
  controllers: [TeamController],
  providers: [TeamService],
})
export class TeamModule {}
