import { IsEnum } from 'class-validator';
import { CampaignSendingProfile } from '../constants/campaign.enums';

export class UpdateCampaignSendingProfileDto {
  @IsEnum(CampaignSendingProfile)
  readonly sendingProfile!: CampaignSendingProfile;
}
