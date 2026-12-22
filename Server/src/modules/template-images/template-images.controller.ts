import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Permission } from '../../common/constants/permission.enum';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import { AuthUser } from '../../common/types/auth-user.type';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CreateTemplateImageFolderDto } from './dto/create-template-image-folder.dto';
import { ListTemplateImagesDto } from './dto/list-template-images.dto';
import { MoveTemplateImageFileDto } from './dto/move-template-image-file.dto';
import { UploadTemplateImageDto } from './dto/upload-template-image.dto';
import { TemplateImagesService } from './template-images.service';
import {
  TemplateImageBrowserResponse,
  TemplateImageFileResponse,
  TemplateImageFolderResponse,
} from './types/template-image.response';

@Controller('template-images')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermission(Permission.TEMPLATES)
export class TemplateImagesController {
  constructor(private readonly templateImagesService: TemplateImagesService) {}

  @Get('browser')
  browse(
    @Query() query: ListTemplateImagesDto,
    @CurrentUser() authUser: AuthUser,
  ): Promise<TemplateImageBrowserResponse> {
    return this.templateImagesService.browse(query, authUser);
  }

  @Post('folders')
  @RequirePermission(Permission.TEMPLATES, 'edit')
  createFolder(
    @Body() dto: CreateTemplateImageFolderDto,
    @CurrentUser() authUser: AuthUser,
  ): Promise<TemplateImageFolderResponse> {
    return this.templateImagesService.createFolder(dto, authUser);
  }

  @Delete('folders/:id')
  @RequirePermission(Permission.TEMPLATES, 'edit')
  removeFolder(
    @Param('id', ParseObjectIdPipe) id: string,
    @CurrentUser() authUser: AuthUser,
  ): Promise<{ deleted: true; id: string }> {
    return this.templateImagesService.removeFolder(id, authUser);
  }

  @Post('upload')
  @RequirePermission(Permission.TEMPLATES, 'edit')
  @UseInterceptors(FileInterceptor('file'))
  upload(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() dto: UploadTemplateImageDto,
    @CurrentUser() authUser: AuthUser,
  ): Promise<TemplateImageFileResponse> {
    return this.templateImagesService.upload(file, dto, authUser);
  }

  @Delete('files/:id')
  @RequirePermission(Permission.TEMPLATES, 'edit')
  removeFile(
    @Param('id', ParseObjectIdPipe) id: string,
    @CurrentUser() authUser: AuthUser,
  ): Promise<{ deleted: true; id: string }> {
    return this.templateImagesService.removeFile(id, authUser);
  }

  @Patch('files/:id/move')
  @RequirePermission(Permission.TEMPLATES, 'edit')
  moveFile(
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: MoveTemplateImageFileDto,
    @CurrentUser() authUser: AuthUser,
  ): Promise<TemplateImageFileResponse> {
    return this.templateImagesService.moveFile(id, dto, authUser);
  }
}
