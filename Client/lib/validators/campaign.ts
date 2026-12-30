import { z } from 'zod';
import { CAMPAIGN_SENDING_PROFILES } from '@/lib/types/campaign';

export const campaignBuilderSchema = z
  .object({
    name: z.string().min(2, 'Campaign name must be at least 2 characters.'),
    description: z.string().optional(),
    channel: z.enum(['email', 'whatsapp']),
    targetMode: z.enum(['segment', 'contacts', 'category', 'city', 'country', 'creator']),
    segmentId: z.string().optional(),
    categoryName: z.string().optional(),
    cityName: z.string().optional(),
    countryName: z.string().optional(),
    createdById: z.string().optional(),
    contactIds: z.array(z.string()).default([]),
    senderAccountIds: z.array(z.string()).min(1, 'Select at least one sender account.'),
    // Optional: custom-message mode has no saved template until launch, when
    // the builder turns the written message into a personal template. Template
    // mode without a pick is blocked in the builder's step validation.
    templateId: z.string().optional().default(''),
    scheduleMode: z.enum(['now', 'scheduled']),
    sendingProfile: z.enum(CAMPAIGN_SENDING_PROFILES).optional(),
    timezone: z.string().min(1, 'Timezone is required.'),
    startAt: z.string().optional(),
    sendingWindowStart: z.string().optional(),
    sendingWindowEnd: z.string().optional(),
    dailyCap: z
      .preprocess(
        (value) => {
          if (value === '' || value === null || value === undefined) {
            return undefined;
          }

          if (typeof value === 'number') {
            return value;
          }

          if (typeof value === 'string') {
            const parsed = Number(value);
            return Number.isNaN(parsed) ? undefined : parsed;
          }

          return undefined;
        },
        z.number().int().min(1).optional(),
      )
      .optional(),
    rampEnabled: z.boolean().optional(),
    rampStartCap: z.coerce.number().int().min(1).optional(),
    rampStepPerDay: z.coerce.number().int().min(0).optional(),
    rampMaxCap: z.coerce.number().int().min(1).optional(),
    mirrorToSentFolder: z.boolean().optional(),
  })
  .superRefine((values, ctx) => {
    if (values.targetMode === 'segment' && !values.segmentId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['segmentId'],
        message: 'Select a segment.',
      });
    }

    if (values.targetMode === 'contacts' && values.contactIds.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['contactIds'],
        message: 'Select at least one contact.',
      });
    }

    if (values.targetMode === 'category' && !values.categoryName) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['categoryName'],
        message: 'Select a category.',
      });
    }

    if (values.targetMode === 'category' && values.categoryName && values.contactIds.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['contactIds'],
        message: 'Select at least one contact in the category.',
      });
    }

    if (values.targetMode === 'city' && !values.cityName) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['cityName'],
        message: 'Select a city.',
      });
    }

    if (values.targetMode === 'country' && !values.countryName) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['countryName'],
        message: 'Select a country.',
      });
    }

    if (values.targetMode === 'creator' && !values.createdById) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['createdById'],
        message: 'Select a creator.',
      });
    }

    if (values.scheduleMode === 'scheduled' && !values.startAt) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['startAt'],
        message: 'Select a start date/time for scheduled campaigns.',
      });
    }
  });

export type CampaignBuilderFormValues = z.infer<typeof campaignBuilderSchema>;
