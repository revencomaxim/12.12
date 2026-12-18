-- ============================================================================
-- YouTuMax Core Runtime Schema Migration (Idempotent, Multi-Profile Isolated)
-- Covers all 24 runtime Supabase tables used by server routes, VideoRadar V2,
-- Vault, Creator Brain, Strategy Board, Dynamic Timeline, and Four-Hands Agent.
-- Safe to run repeatedly on staging or production PostgreSQL / Supabase DBs.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Global VideoRadar & Audio Catalog (Shared across creators, server-curated)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.global_creators (
  handle TEXT PRIMARY KEY,
  display_name TEXT,
  niche_tags TEXT[] NOT NULL DEFAULT '{}',
  followers_count BIGINT,
  median_views BIGINT,
  profile_pic_url TEXT,
  last_scraped_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.global_reels (
  shortcode TEXT PRIMARY KEY,
  permalink TEXT,
  creator_handle TEXT NOT NULL DEFAULT 'unknown',
  title TEXT NOT NULL DEFAULT '',
  caption TEXT,
  thumb_url TEXT,
  thumb_r2_url TEXT,
  video_url TEXT,
  video_r2_url TEXT,
  views BIGINT NOT NULL DEFAULT 0,
  likes BIGINT NOT NULL DEFAULT 0,
  comments BIGINT NOT NULL DEFAULT 0,
  duration_sec DOUBLE PRECISION,
  outlier_score DOUBLE PRECISION,
  posted_at TIMESTAMPTZ,
  language TEXT,
  video_format TEXT,
  format_confidence DOUBLE PRECISION,
  format_source TEXT,
  verified_niche TEXT,
  niche_tags TEXT[] NOT NULL DEFAULT '{}',
  niche_clusters TEXT[] NOT NULL DEFAULT '{}',
  discovery_channel TEXT,
  audio_id TEXT,
  audio_title TEXT,
  audio_artist TEXT,
  transcript TEXT,
  deep_analysis_json JSONB,
  is_low_craft BOOLEAN NOT NULL DEFAULT FALSE,
  is_shock_or_graphic BOOLEAN NOT NULL DEFAULT FALSE,
  media_unavailable BOOLEAN NOT NULL DEFAULT FALSE,
  vault_saved BOOLEAN NOT NULL DEFAULT FALSE,
  serve_count INTEGER NOT NULL DEFAULT 0,
  last_served_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_global_reels_clusters_gin
  ON public.global_reels USING GIN (niche_clusters);
CREATE INDEX IF NOT EXISTS idx_global_reels_tags_gin
  ON public.global_reels USING GIN (niche_tags);
CREATE INDEX IF NOT EXISTS idx_global_reels_verified_niche_views
  ON public.global_reels (verified_niche, video_format, views DESC)
  WHERE media_unavailable IS NOT TRUE AND is_low_craft IS NOT TRUE;
CREATE INDEX IF NOT EXISTS idx_global_reels_creator_posted
  ON public.global_reels (creator_handle, posted_at DESC);

CREATE TABLE IF NOT EXISTS public.global_audio_tracks (
  audio_id TEXT PRIMARY KEY,
  title TEXT NOT NULL DEFAULT '',
  artist TEXT NOT NULL DEFAULT '',
  cover_url TEXT,
  audio_url TEXT,
  audio_r2_url TEXT,
  duration_sec DOUBLE PRECISION,
  usage_count INTEGER NOT NULL DEFAULT 0,
  niche_tags TEXT[] NOT NULL DEFAULT '{}',
  mood_tags TEXT[] NOT NULL DEFAULT '{}',
  is_trending BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 2. Per-User & Per-Profile Vault, Audio, Channels, Impressions & Seen History
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.user_vault_reels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  profile_id TEXT NOT NULL DEFAULT 'default',
  shortcode TEXT NOT NULL,
  notes TEXT,
  vault_category TEXT,
  vault_tags TEXT[] NOT NULL DEFAULT '{}',
  analysis_status TEXT NOT NULL DEFAULT 'idle',
  dna_adapt_prep_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, profile_id, shortcode)
);

CREATE INDEX IF NOT EXISTS idx_user_vault_reels_scope
  ON public.user_vault_reels (user_id, profile_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.user_saved_audio (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  profile_id TEXT NOT NULL DEFAULT 'default',
  audio_id TEXT NOT NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, profile_id, audio_id)
);

CREATE INDEX IF NOT EXISTS idx_user_saved_audio_scope
  ON public.user_saved_audio (user_id, profile_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.user_tracked_channels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  profile_id TEXT NOT NULL DEFAULT 'default',
  handle TEXT NOT NULL,
  display_name TEXT,
  notes TEXT,
  last_synced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, profile_id, handle)
);

CREATE INDEX IF NOT EXISTS idx_user_tracked_channels_scope
  ON public.user_tracked_channels (user_id, profile_id);

CREATE TABLE IF NOT EXISTS public.user_seen_videos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  profile_id TEXT NOT NULL DEFAULT 'default',
  video_id TEXT NOT NULL,
  seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, video_id)
);

CREATE INDEX IF NOT EXISTS idx_user_seen_videos_user
  ON public.user_seen_videos (user_id, seen_at DESC);

CREATE TABLE IF NOT EXISTS public.user_reel_impressions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  profile_id TEXT NOT NULL DEFAULT 'default',
  shortcode TEXT NOT NULL,
  interaction TEXT NOT NULL DEFAULT 'viewed',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_reel_impressions_scope
  ON public.user_reel_impressions (user_id, profile_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 3. VideoRadar Profiles, Taste DNA Calibration & Niche Learning Engine
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.user_radar_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  profile_id TEXT NOT NULL DEFAULT 'default',
  niche_key TEXT NOT NULL DEFAULT 'general',
  niche_signature TEXT,
  primary_niche TEXT,
  target_language TEXT DEFAULT 'English',
  radar_status TEXT NOT NULL DEFAULT 'ready',
  last_seeded_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, profile_id, niche_key)
);

CREATE TABLE IF NOT EXISTS public.user_radar_feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  profile_id TEXT NOT NULL DEFAULT 'default',
  shortcode TEXT NOT NULL,
  signal TEXT NOT NULL,
  features_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, profile_id, shortcode)
);

CREATE INDEX IF NOT EXISTS idx_user_radar_feedback_scope
  ON public.user_radar_feedback (user_id, profile_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS public.user_radar_taste (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  profile_id TEXT NOT NULL DEFAULT 'default',
  signal_count INTEGER NOT NULL DEFAULT 0,
  taste_vector_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, profile_id)
);

CREATE TABLE IF NOT EXISTS public.niche_sync_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  niche_key TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'my_niche',
  reels_saved INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'completed',
  synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_niche_sync_log_key
  ON public.niche_sync_log (niche_key, synced_at DESC);

CREATE TABLE IF NOT EXISTS public.niche_learning_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  profile_id TEXT NOT NULL DEFAULT 'default',
  niche TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  progress_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_niche_learning_jobs_scope
  ON public.niche_learning_jobs (user_id, profile_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.niche_learning_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id UUID REFERENCES public.niche_learning_jobs(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  profile_id TEXT NOT NULL DEFAULT 'default',
  shortcode TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  extracted_pattern_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.viral_patterns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  niche_key TEXT NOT NULL,
  pattern_type TEXT NOT NULL DEFAULT 'hook',
  title TEXT NOT NULL,
  mechanics TEXT NOT NULL,
  example_shortcodes TEXT[] NOT NULL DEFAULT '{}',
  score DOUBLE PRECISION NOT NULL DEFAULT 1.0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_viral_patterns_niche
  ON public.viral_patterns (niche_key, score DESC);

CREATE TABLE IF NOT EXISTS public.user_niche_playbooks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  profile_id TEXT NOT NULL DEFAULT 'default',
  niche TEXT NOT NULL,
  playbook_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, profile_id)
);

-- ----------------------------------------------------------------------------
-- 4. Creator Assets: SFX Library, Quick Image Notes, Strategy Board & Timeline
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.sfx_library (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Transitions',
  tags TEXT[] NOT NULL DEFAULT '{}',
  duration_sec DOUBLE PRECISION,
  audio_url TEXT NOT NULL,
  r2_url TEXT,
  license TEXT NOT NULL DEFAULT 'CC0',
  attribution TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sfx_library_category
  ON public.sfx_library (category, is_active);

CREATE TABLE IF NOT EXISTS public.user_image_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  profile_id TEXT NOT NULL DEFAULT 'default',
  title TEXT NOT NULL DEFAULT '',
  caption TEXT,
  image_url TEXT NOT NULL,
  thumb_url TEXT,
  tags TEXT[] NOT NULL DEFAULT '{}',
  folder TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_image_notes_scope
  ON public.user_image_notes (user_id, profile_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.strategy_board_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  profile_id TEXT NOT NULL DEFAULT 'default',
  board_id TEXT NOT NULL DEFAULT 'default-board',
  item_type TEXT NOT NULL DEFAULT 'note',
  ref_shortcode TEXT,
  title TEXT NOT NULL DEFAULT '',
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  pos_x INTEGER NOT NULL DEFAULT 0,
  pos_y INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_strategy_board_items_scope
  ON public.strategy_board_items (user_id, profile_id, board_id, created_at ASC);

CREATE TABLE IF NOT EXISTS public.timeline_items (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  profile_id TEXT NOT NULL DEFAULT 'default',
  tab_name TEXT NOT NULL DEFAULT 'Upcoming',
  item_type TEXT NOT NULL DEFAULT 'note',
  title TEXT NOT NULL DEFAULT '',
  notes TEXT,
  ref_id TEXT,
  ref_shortcode TEXT,
  scheduled_for TEXT,
  scheduled_date TEXT,
  status TEXT NOT NULL DEFAULT 'planned',
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_timeline_items_scope
  ON public.timeline_items (user_id, profile_id, tab_name, created_at DESC);

-- ----------------------------------------------------------------------------
-- 5. Four-Hands AI Agent Persistence (Threads, Messages, Undo Ledger, Memory)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.agent_threads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  profile_id TEXT NOT NULL DEFAULT 'default',
  title TEXT NOT NULL DEFAULT 'New Conversation',
  rolling_summary TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_agent_threads_scope
  ON public.agent_threads (user_id, profile_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS public.agent_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id UUID NOT NULL REFERENCES public.agent_threads(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  profile_id TEXT NOT NULL DEFAULT 'default',
  role TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  receipts_json JSONB,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_agent_messages_thread
  ON public.agent_messages (thread_id, created_at ASC);

CREATE TABLE IF NOT EXISTS public.agent_action_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  profile_id TEXT NOT NULL DEFAULT 'default',
  tool_name TEXT NOT NULL,
  entity_kind TEXT NOT NULL,
  entity_id TEXT,
  before_payload JSONB,
  after_payload JSONB,
  reverted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_agent_action_ledger_batch
  ON public.agent_action_ledger (user_id, profile_id, batch_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.agent_episodic_memories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  profile_id TEXT NOT NULL DEFAULT 'default',
  category TEXT NOT NULL DEFAULT 'preference',
  memory_text TEXT NOT NULL,
  confidence DOUBLE PRECISION NOT NULL DEFAULT 0.85,
  dismissed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_agent_episodic_memories_scope
  ON public.agent_episodic_memories (user_id, profile_id, updated_at DESC)
  WHERE dismissed_at IS NULL;

-- ----------------------------------------------------------------------------
-- 6. Default-Deny Row Level Security (Service-Role Server Access Enforced)
-- ----------------------------------------------------------------------------

ALTER TABLE public.user_vault_reels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_saved_audio ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_tracked_channels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_seen_videos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_reel_impressions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_radar_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_radar_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_radar_taste ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.niche_learning_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.niche_learning_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_niche_playbooks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_image_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.strategy_board_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.timeline_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_threads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_action_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_episodic_memories ENABLE ROW LEVEL SECURITY;
