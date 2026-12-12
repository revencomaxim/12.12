import { relations } from 'drizzle-orm';
import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  uid: text('uid').primaryKey(),
  email: text('email').notNull(),
  displayName: text('display_name').default('').notNull(),
  photoUrl: text('photo_url').default('').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const studioRecords = pgTable(
  'studio_records',
  {
    userUid: text('user_uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    collection: text('collection').notNull(),
    recordId: text('record_id').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    clientUpdatedAt: text('client_updated_at').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userUid, table.collection, table.recordId] }),
    index('studio_records_user_collection_idx').on(table.userUid, table.collection),
  ]
);

export const workspaceSettings = pgTable('workspace_settings', {
  userUid: text('user_uid')
    .primaryKey()
    .references(() => users.uid, { onDelete: 'cascade' }),
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
  clientUpdatedAt: text('client_updated_at').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const studioMedia = pgTable(
  'studio_media',
  {
    userUid: text('user_uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    mediaId: text('media_id').notNull(),
    kind: text('kind').default('carousel_photo').notNull(),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    width: integer('width').default(1080).notNull(),
    height: integer('height').default(1350).notNull(),
    byteSize: integer('byte_size').default(0).notNull(),
    dataUrl: text('data_url').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userUid, table.mediaId] }),
    index('studio_media_user_kind_idx').on(table.userUid, table.kind),
  ]
);

export const userProfiles = pgTable('user_profiles', {
  userUid: text('user_uid')
    .primaryKey()
    .references(() => users.uid, { onDelete: 'cascade' }),
  instagramHandle: text('instagram_handle').default('').notNull(),
  instagramUrl: text('instagram_url').default('').notNull(),
  niche: text('niche').default('').notNull(),
  nichePresetId: text('niche_preset_id').default('custom').notNull(),
  niches: jsonb('niches').$type<string[]>().default([]).notNull(),
  occupationsSkills: jsonb('occupations_skills').$type<string[]>().default([]).notNull(),
  businessType: text('business_type').default('solo-creator').notNull(),
  businessModels: jsonb('business_models').$type<string[]>().default([]).notNull(),
  brandVoices: jsonb('brand_voices').$type<string[]>().default([]).notNull(),
  primaryGrowthObjective: text('primary_growth_objective').default('followers-subscribers').notNull(),
  targetFollowersMilestone: text('target_followers_milestone').default('').notNull(),
  weeklyCadence: text('weekly_cadence').default('').notNull(),
  brandVoiceStyle: jsonb('brand_voice_style').$type<Record<string, unknown>>().default({}).notNull(),
  currentBottleneck: text('current_bottleneck').default('opening-hooks').notNull(),
  analyzedLinks: jsonb('analyzed_links').$type<Array<Record<string, unknown>>>().default([]).notNull(),
  viralVideos: jsonb('viral_videos').$type<Array<Record<string, unknown>>>().default([]).notNull(),
  viralVideoInsights: jsonb('viral_video_insights').$type<Record<string, unknown>>().default({}).notNull(),
  aiContext: jsonb('ai_context').$type<Record<string, unknown>>().default({}).notNull(),
  onboardingCompletedAt: timestamp('onboarding_completed_at', { withTimezone: true }),
  onboardingSkippedAt: timestamp('onboarding_skipped_at', { withTimezone: true }),
  tourCompletedAt: timestamp('tour_completed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many, one }) => ({
  records: many(studioRecords),
  media: many(studioMedia),
  settings: one(workspaceSettings, {
    fields: [users.uid],
    references: [workspaceSettings.userUid],
  }),
  profile: one(userProfiles, {
    fields: [users.uid],
    references: [userProfiles.userUid],
  }),
}));

export const userProfilesRelations = relations(userProfiles, ({ one }) => ({
  owner: one(users, {
    fields: [userProfiles.userUid],
    references: [users.uid],
  }),
}));

export const studioRecordsRelations = relations(studioRecords, ({ one }) => ({
  owner: one(users, {
    fields: [studioRecords.userUid],
    references: [users.uid],
  }),
}));

export const workspaceSettingsRelations = relations(workspaceSettings, ({ one }) => ({
  owner: one(users, {
    fields: [workspaceSettings.userUid],
    references: [users.uid],
  }),
}));

export const studioMediaRelations = relations(studioMedia, ({ one }) => ({
  owner: one(users, {
    fields: [studioMedia.userUid],
    references: [users.uid],
  }),
}));

export const aiCache = pgTable(
  'ai_cache',
  {
    cacheKey: text('cache_key').primaryKey(),
    taskType: text('task_type').notNull(),
    modelUsed: text('model_used').notNull(),
    promptVersion: text('prompt_version').default('v1').notNull(),
    voiceDnaVersion: text('voice_dna_version').default('vdna:off').notNull(),
    responseJson: jsonb('response_json').$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (table) => [index('ai_cache_task_expires_idx').on(table.taskType, table.expiresAt)]
);

export const instagramBotConfig = pgTable('instagram_bot_config', {
  singletonId: integer('singleton_id').primaryKey().default(1),
  botHandle: text('bot_handle').default('youtumaxapp').notNull(),
  igAccountId: text('ig_account_id').default('17841475114186248').notNull(),
  loginConfigId: text('login_config_id').default('1888120895693987').notNull(),
  accessToken: text('access_token').default('').notNull(),
  appSecret: text('app_secret').default('').notNull(),
  webhookVerifyToken: text('webhook_verify_token').default('youtumax_verify_2026_9f3a').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  updatedBy: text('updated_by').default('system').notNull(),
});

export const instagramPairingCodes = pgTable(
  'instagram_pairing_codes',
  {
    code: text('code').primaryKey(),
    userId: text('user_id').notNull(),
    expiresAt: bigint('expires_at', { mode: 'number' }).notNull(),
    usedAt: bigint('used_at', { mode: 'number' }),
  },
  (table) => [index('instagram_pairing_codes_user_idx').on(table.userId)]
);

export const instagramUserLinks = pgTable(
  'instagram_user_links',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    igsid: text('igsid').notNull().unique(),
    igUsernameHint: text('ig_username_hint'),
    lastMessageAt: timestamp('last_message_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('instagram_user_links_user_idx').on(table.userId)]
);

export const instagramWebhookDedupe = pgTable('instagram_webhook_dedupe', {
  mid: text('mid').primaryKey(),
  receivedAt: bigint('received_at', { mode: 'number' }).notNull(),
});

export const instagramDmInbox = pgTable(
  'instagram_dm_inbox',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    igsid: text('igsid').notNull(),
    mid: text('mid').notNull(),
    mediaType: text('media_type').notNull(),
    sourceUrl: text('source_url'),
    senderNote: text('sender_note'),
    commandMode: text('command_mode').default('default').notNull(),
    status: text('status').notNull(),
    errorMessage: text('error_message'),
    blueprintSummaryJson: jsonb('blueprint_summary_json'),
    tailoredConceptsJson: jsonb('tailored_concepts_json'),
    extractedHookTemplateJson: jsonb('extracted_hook_template_json'),
    adaptedHooksJson: jsonb('adapted_hooks_json'),
    lightingBreakdownJson: jsonb('lighting_breakdown_json'),
    autoBoardJson: jsonb('auto_board_json'),
    thumbnailUrl: text('thumbnail_url'),
    botReplyPreview: text('bot_reply_preview'),
    isSimulated: boolean('is_simulated').default(false).notNull(),
    archived: boolean('archived').default(false).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('instagram_dm_inbox_user_created_idx').on(table.userId, table.createdAt)]
);

export const usageLedger = pgTable(
  'usage_ledger',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    workflowType: text('workflow_type').notNull(),
    modelId: text('model_id').notNull(),
    inputTokens: integer('input_tokens').default(0).notNull(),
    outputTokens: integer('output_tokens').default(0).notNull(),
    estimatedUsd: numeric('estimated_usd', { precision: 12, scale: 6 }).default('0').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('usage_ledger_user_created_idx').on(table.userId, table.createdAt)]
);

export const instagramWebhookLogs = pgTable(
  'instagram_webhook_logs',
  {
    id: text('id').primaryKey(),
    receivedAt: timestamp('received_at', { withTimezone: true }).defaultNow().notNull(),
    httpStatus: integer('http_status').notNull(),
    signatureValid: boolean('signature_valid').notNull(),
    signatureDetail: text('signature_detail'),
    senderIgsid: text('sender_igsid'),
    matchedCode: text('matched_code'),
    matchedReelUrl: text('matched_reel_url'),
    actionKind: text('action_kind'),
    outboundReplyStatus: text('outbound_reply_status').default('skipped').notNull(),
    outboundReplyError: text('outbound_reply_error'),
    payloadFormat: text('payload_format').default('unknown').notNull(),
  },
  (table) => [index('instagram_webhook_logs_received_idx').on(table.receivedAt)]
);


