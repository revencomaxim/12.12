/**
 * Pure, unit-testable utilities for:
 *  1. Intent-Gated Context Isolation (Pure Discovery vs. Workspace Reference Mode)
 *  2. Minimal Copilot loading phase labels (no debug/self-correcting clutter)
 *  3. Strict Viral Performance + AI Relevance Filtering (with Empty-Over-Garbage rule)
 *  4. Video Radar anti-repeat seen-video memory, canonical URL dedup, and refresh/angle rotation
 */

import { foldForMatch } from './textFoldUtils.ts';
import { normalizeUiLanguage, type UiLanguage } from '../i18n/supportedLanguages.ts';
import { translateFromActiveLanguage } from '../i18n/activeUiLanguageStore.ts';

export type CopilotContextScope = 'auto' | 'discovery' | 'workspace';
export type ResolvedCopilotContextMode = 'discovery' | 'workspace';

export interface IntentClassificationInput {
  message: string;
  scopeOverride?: CopilotContextScope;
  hasMention?: boolean;
  hasSelectedContextExplicit?: boolean;
}

export interface IntentClassificationResult {
  mode: ResolvedCopilotContextMode;
  reason: string;
}

const WORKSPACE_EXPLICIT_PATTERNS: RegExp[] = [
  /@\[[^\]]+\]/i,
  /(^|\s)@(?:script|blueprint|board|card|video|note|vault|hook|scene|shot|studio|radar|calendar|analytics|profile|voice)(?![\p{L}\p{N}])/iu,
  /(?<![\p{L}\p{N}])(?:this|that|these|those|the\s+current|my\s+current|the\s+open|the\s+active|dieses|diesen|dieser|mein\s+aktuelle[sr]?|mein\s+offene[sr]?|acest|aceasta|scriptul\s+meu\s+activ|este|esta|mi\s+guion\s+activo|ce|cette|mon\s+script\s+actif|questo|questa|il\s+mio\s+script\s+attivo|meu\s+roteiro\s+ativo|этот|эта|это|мой\s+открытый|мой\s+текущий|мой\s+активный)\s+(?:video|clip|reel|short|script|draft|blueprint|breakdown|analysis|board|card|node|scene|scenes|shot|shots|cut|cuts|hook|hooks|note|notes|vault|item|carousel|calendar|post|analytics|metrics|channel|profile|voice\s*dna|workflow|skript|entwurf|kalender|notiz|karussell|scriptul|carusel|guion|borrador|calendario|carrusel|brouillon|calendrier|carrousel|bozza|carosello|roteiro|rascunho|carrossel|сценарий|черновик|хук|бит|кадр|карусель|календарь|заметк\p{L}*|доск\p{L}*|профиль|днк)(?![\p{L}\p{N}])/iu,
  /(?<![\p{L}\p{N}])(?:(?:my|our|mein(?:e|en|em|er|es)?|unser(?:e|en)?|meu|mea|mei|mele|mi|mis|mon|ma|mes|il\s+mio|la\s+mia|i\s+miei|meu|minha|meus|мой|моя|мое|мои|моих|моем|моего|наш\p{L}*)\s+(?:(?:saved|tracked|open|current|latest|active|existing|gespeicherten?|beobachteten?|offenen?|aktuellen?|salvate|urmarite|guardados?|seguidos?|enregistres?|suivies?|salvati|monitorati|salvos?|monitorados?|сохраненн\p{L}*|отслеживаем\p{L}*|открыт\p{L}*|текущ\p{L}*)\s+)?(?:script|scripts|draft|drafts|blueprint|blueprints|video|videos|footage|clip|clips|board|boards|card|cards|vault|note|notes|calendar|schedule|analytics|metrics|stats|channel|channels|account|profile|voice\s*dna|voice|tone|gear|camera|setup|studio|workflow|niche|brand|audience|content\s+pillars?|filming|shoot|retakes?|ideas?|pipeline|tasks?|deadlines?|stories|carousels?|offer|offers|series|ctas?|taboo\s+words?|banned\s+words?|posting\s+(?:goal|schedule|frequency|rhythm)|skript(?:e)?|kanale|kanal|notiz(?:en)?|kalender|profil|stimme|nische|marke|dna|verbotene\s+worter|brief|scripturi|scenari(?:u|ile)|canale(?:le)?|notite|nisa|brand|adn|guion(?:es)?|canales|notas?|calendario|nicho|marca|voz|brouillon|chaines|notes|calendrier|voix|niche|marque|bozza|canali|nicchia|roteiro(?:s)?|canais|сценари\p{L}*|черновик\p{L}*|заметк\p{L}*|календар\p{L}*|канал\p{L}*|профил\p{L}*|голос\p{L}*|ниш\p{L}*|бренд\p{L}*|аудитори\p{L}*|днк|запрещенн\p{L}*\s+слов\p{L}*|карточк\p{L}*|доск\p{L}*|последн\p{L}*\s+(?:сценарий|концепци\p{L}*))|(?:scriptul|scripturile|scenariul|scenariile|canalele|notitele|calendarul|seiful|profilul|contul)\s+(?:meu|mea|mei|mele|nostru|noastra))(?![\p{L}\p{N}])/iu,
  /(?<![\p{L}\p{N}])(?:tighten|rewrite|polish|fix|audit|review|critique|shorten|expand|punch\s+up|update|edit|delete|remove|pin|drop|send|move|schedule|save|uberarbeite|schreib\s+um|kurze|prufe|verschiebe|speichere|rescrie|scurteaza|evalueaza|muta|salveaza|reescribe|acorta|audita|mueve|guarda|reecris|raccourcis|audite|deplace|enregistre|riscrivi|accorcia|valuta|sposta|salva|reescreva|encurte|audite|mova|salve|перепиши|сократи|проанализируй|отредактируй|улучши|перенеси|отправь|сохрани|преврати(?:те)?)\s+(?:(?:scene|shot|cut|hook|line|intro|outro|beat|section|this|that|it|the\s+script|the\s+blueprint|the\s+board|to\s+filming|to\s+studio|to\s+board|to\s+calendar|to\s+vault|to\s+notes)|(?:den\s+hook|das\s+skript|mein\s+skript|beat\s+\d+|in\s+den\s+kalender|in\s+den\s+swipe\s+vault)|(?:hook-ul|scriptul|in\s+calendar|in\s+swipe\s+vault)|(?:el\s+guion|mi\s+guion|el\s+gancho|en\s+mi\s+calendario)|(?:le\s+script|mon\s+script|l'accroche|dans\s+mon\s+calendrier)|(?:lo\s+script|il\s+mio\s+script|nel\s+mio\s+calendario)|(?:o\s+roteiro|meu\s+roteiro|no\s+meu\s+calendario)|(?:мой\s+(?:открытый\s+|текущий\s+)?сценарий|этот\s+сценарий|хук|бит\s+\d+|кадры|в\s+режим\s+съемки|в\s+календарь|в\s+swipe\s+vault))(?![\p{L}\p{N}])/iu,
  /(?<![\p{L}\p{N}])(?:in|on|from|im|in\s+meinem|en|dans|nel|no|в|на|из)\s+(?:my|this|the|meinem|acest|mi|mon|mio|meu|моем|этом|моей)\s+(?:workspace|board|agent\s+board|script\s+studio|filming\s+mode|video\s+analyzer|blueprint|vault|calendar|notes|pipeline|quick\s+ig\s+stories|creator\s+dna|brand\s+dna|projekte|proiecte|proyectos|projets|progetti|projetos|проекты|студии|режим\s+съемки|календаре|заметках|swipe\s+vault)(?![\p{L}\p{N}])/iu,
  /(?<![\p{L}\p{N}])(?:send\s+to\s+filming|filming\s+mode|voice\s+dna|creator\s+dna|brand\s+dna|creator\s+memory|what(?:'s| is)\s+on\s+my\s+(?:screen|board|calendar)|adapt\s+(?:these|this|them|it)\s+to\s+my\s+(?:workflow|voice|channel|gear|style)|drehmodus|modul\s+de\s+filmare|modo\s+de\s+grabacion|mode\s+tournage|modalita\s+riprese|modo\s+de\s+gravacao|режим\s+съемки|voice\s+днк|днк\s+голоса|мой\s+голос\s+автора)(?![\p{L}\p{N}])/iu,
  /(?<![\p{L}\p{N}])(?:filming\s+slots?|filming\s+schedule|filming\s+days?|next\s+shoot|taboo\s+words?|banned\s+words?|words?\s+to\s+avoid|what\s+did\s+i\s+save|how\s+many\s+(?:notes?|scripts?|tasks?|items?|cards?|carousels?|stories)(?:\s*(?:and|or|,)\s*(?:notes?|scripts?|tasks?|items?|cards?|carousels?|stories))*\s+(?:do\s+i\s+have|are\s+(?:in|saved))|quote\s+(?:the\s+)?(?:opening|beat\s*0|first\s+line|hook\s+from|hook\s+of)|verbotene\s+worter|cuvinte\s+interzise|palabras\s+prohibidas|mots\s+interdits|parole\s+vietate|palavras\s+proibidas|запрещенн\p{L}*\s+слова|табу\s+слова)(?![\p{L}\p{N}])/iu,
];

const DISCOVERY_OPEN_ENDED_PATTERNS: RegExp[] = [
  /(?<![\p{L}\p{N}])(?:trending|viral|popular|top|best|breakout|emerging|new|fresh|latest|hot|virale[ns]?|beliebt|trendend|virales?|populares?|tendance|viraux|virali|popolari|virais|em\s+alta|вирусн\p{L}*|виральн\p{L}*|трендов\p{L}*|популярн\p{L}*|лучш\p{L}*|свеж\p{L}*)(?![\p{L}\p{N}])/iu,
  /(?<![\p{L}\p{N}])(?:find|discover|explore|research|scout|search|show\s+me|give\s+me|what(?:'s|\s+is|\s+are)|finde|entdecke|suche|zeig\s+mir|gaseste|cauta|encuentra|busca|trouve(?:z)?|cherche(?:z)?|trova|cerca|encontre|busque|найди|поищи|покажи|какие\s+сейчас)(?![\p{L}\p{N}])/iu,
  /(?<![\p{L}\p{N}])(?:formats?|styles?|hooks?|examples?|creators?|niches?|ideas?|trends?|angles?|editing\s+styles?|motion\s+graphics|reels?|shorts?|tiktoks?|youtube|formate|ideen|stile|idei|formatos|estilos|ganchos|accroches|idees|formati|idee|формат\p{L}*|стил\p{L}*|хук\p{L}*|пример\p{L}*|иде\p{L}*|тренд\p{L}*|рилс\p{L}*|шортс\p{L}*|тикток|ютуб)(?![\p{L}\p{N}])/iu,
];

/**
 * Classifies a Copilot turn into `discovery` (objective, unbiased research) or
 * `workspace` (contextualized to active screen, scripts, Voice DNA, and Creator Memory).
 */
export function classifyCopilotIntent(
  input: IntentClassificationInput
): IntentClassificationResult {
  const override = input.scopeOverride ?? 'auto';
  if (override === 'discovery') {
    return { mode: 'discovery', reason: 'explicit_discovery_override' };
  }
  if (override === 'workspace') {
    return { mode: 'workspace', reason: 'explicit_workspace_override' };
  }

  const msg = foldForMatch(String(input.message || '').trim());
  if (!msg) {
    return { mode: 'discovery', reason: 'empty_message_default' };
  }

  if (input.hasMention) {
    return { mode: 'workspace', reason: 'explicit_mention' };
  }

  if (input.hasSelectedContextExplicit) {
    return { mode: 'workspace', reason: 'explicit_selected_context' };
  }

  // Explicit request to ignore/exclude the user's vault or workspace takes precedence over mentioning "my vault"
  if (
    /(?<![\p{L}\p{N}])(?:unrelated\s+to\s+my|outside\s+(?:of\s+)?my\s+(?:vault|workspace|saved)|ignore\s+my\s+(?:vault|workspace|saved)|unabhangig\s+von\s+meinem|in\s+afara\s+seifului|fuera\s+de\s+mi\s+boveda|hors\s+de\s+mon\s+coffre|fuori\s+dal\s+mio\s+vault|fora\s+do\s+meu\s+cofre|не\s+связанн\p{L}*\s+с\s+моим|без\s+опоры\s+на\s+мо[ий])(?![\p{L}\p{N}])/iu.test(
      msg
    )
  ) {
    return { mode: 'discovery', reason: 'explicit_workspace_exclusion' };
  }

  for (const pattern of WORKSPACE_EXPLICIT_PATTERNS) {
    if (pattern.test(msg)) {
      return { mode: 'workspace', reason: 'workspace_reference_detected' };
    }
  }

  for (const pattern of DISCOVERY_OPEN_ENDED_PATTERNS) {
    if (pattern.test(msg)) {
      return { mode: 'discovery', reason: 'open_ended_discovery' };
    }
  }

  // Default to discovery when no personal/workspace asset is referenced so
  // open-ended questions stay clean and unpolluted by active screen bias.
  return { mode: 'discovery', reason: 'general_unbiased_default' };
}

/**
 * Maps internal tool names / backend stages into a single quiet, luxury studio phase label.
 * Never exposes raw tool identifiers, `(self-correcting)` tags, or raw filenames.
 */
export function mapCopilotToolToMinimalPhase(
  toolOrLabel?: string | null
): string {
  const raw = String(toolOrLabel || '').toLowerCase();
  if (!raw) return translateFromActiveLanguage('board:copilotPhases.thinking', undefined, 'Thinking...');

  if (
    raw.includes('search') ||
    raw.includes('video') ||
    raw.includes('radar') ||
    raw.includes('scout') ||
    raw.includes('web') ||
    raw.includes('ground') ||
    raw.includes('discover') ||
    raw.includes('youtube') ||
    raw.includes('instagram') ||
    raw.includes('tiktok')
  ) {
    return translateFromActiveLanguage('board:copilotPhases.searching', undefined, 'Searching...');
  }

  if (
    raw.includes('blueprint') ||
    raw.includes('analyz') ||
    raw.includes('audit') ||
    raw.includes('inspect') ||
    raw.includes('read') ||
    raw.includes('get_') ||
    raw.includes('fetch') ||
    raw.includes('score') ||
    raw.includes('filter') ||
    raw.includes('memory')
  ) {
    return translateFromActiveLanguage('board:copilotPhases.analyzing', undefined, 'Analyzing...');
  }

  if (
    raw.includes('script') ||
    raw.includes('draft') ||
    raw.includes('write') ||
    raw.includes('synthes') ||
    raw.includes('generat') ||
    raw.includes('compose') ||
    raw.includes('final')
  ) {
    return translateFromActiveLanguage('board:copilotPhases.drafting', undefined, 'Drafting...');
  }

  if (
    raw.includes('pin_') ||
    raw.includes('create_') ||
    raw.includes('update_') ||
    raw.includes('save') ||
    raw.includes('board') ||
    raw.includes('calendar') ||
    raw.includes('filming')
  ) {
    return translateFromActiveLanguage('board:copilotPhases.updating', undefined, 'Updating...');
  }

  return translateFromActiveLanguage('board:copilotPhases.thinking', undefined, 'Thinking...');
}

/* -------------------------------------------------------------------------- */
/* Viral Video Discovery, Canonical URL Deduplication & Relevance Filtering   */
/* -------------------------------------------------------------------------- */

export interface DiscoverableVideoCandidate {
  id?: string;
  videoId?: string;
  url?: string;
  videoUrl?: string;
  title?: string;
  caption?: string;
  snippet?: string;
  channelTitle?: string;
  creatorHandle?: string;
  platform?: string;
  viewsLabel?: string;
  viewCount?: number;
  likesCount?: number;
  durationLabel?: string;
  durationSec?: number;
  publishedLabel?: string;
  thumbnailUrl?: string;
  tags?: string[];
  relevanceScore?: number;
  relevanceReason?: string;
}

/**
 * Normalizes YouTube, Instagram, and TikTok URLs into canonical lowercase identifiers
 * so `youtu.be/abc`, `youtube.com/watch?v=abc&t=5s`, and `youtube.com/shorts/abc`
 * all collapse to the same deduplication key.
 */
export function normalizeCanonicalVideoUrl(rawUrl?: string | null): string {
  const input = String(rawUrl || '').trim();
  if (!input) return '';

  try {
    const withProto = /^https?:\/\//i.test(input) ? input : `https://${input}`;
    const u = new URL(withProto);
    const host = u.hostname.replace(/^www\./i, '').toLowerCase();
    const path = u.pathname.replace(/\/+$/, '');

    // YouTube watch / shorts / embed / youtu.be
    if (host === 'youtu.be') {
      const id = path.split('/').filter(Boolean)[0];
      if (id) return `yt:${id}`;
    }
    if (host.endsWith('youtube.com')) {
      const v = u.searchParams.get('v');
      if (v) return `yt:${v}`;
      const shortsMatch = path.match(/^\/(?:shorts|embed|live)\/([A-Za-z0-9_-]{4,})/i);
      if (shortsMatch) return `yt:${shortsMatch[1]}`;
    }

    // Instagram reel / p / tv
    if (host.endsWith('instagram.com')) {
      const igMatch = path.match(/^\/(?:reel|reels|p|tv)\/([A-Za-z0-9_-]+)/i);
      if (igMatch) return `ig:${igMatch[1]}`;
    }

    // TikTok video
    if (host.endsWith('tiktok.com')) {
      const ttMatch = path.match(/\/video\/(\d+)/i);
      if (ttMatch) return `tt:${ttMatch[1]}`;
    }

    return `${host}${path}`.toLowerCase();
  } catch {
    return input.toLowerCase().replace(/[?#].*$/, '').replace(/\/+$/, '');
  }
}

export function extractCanonicalVideoKey(video: {
  id?: string;
  videoId?: string;
  url?: string;
  videoUrl?: string;
  platform?: string;
}): string {
  const fromUrl = normalizeCanonicalVideoUrl(video.videoUrl || video.url || '');
  if (fromUrl) return fromUrl;

  const platform = String(video.platform || '').toLowerCase();
  const rawId = String(video.videoId || video.id || '').trim();
  if (!rawId) return '';
  if (platform.includes('youtube')) return `yt:${rawId}`;
  if (platform.includes('instagram')) return `ig:${rawId}`;
  if (platform.includes('tiktok')) return `tt:${rawId}`;
  return rawId.toLowerCase();
}

/**
 * Parses view count labels like `"480K views"`, `"1.2M"`, `"24,500 views"`, or numbers into integers.
 */
export function parseCompactViewCount(value?: string | number | null): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.max(0, Math.round(value));
  }
  const str = String(value || '').trim();
  if (!str) return 0;

  // Match compact notation like 1.2M, 480K, 2.4B
  const compact = str.match(/(\d+(?:[.,]\d+)?)\s*([KMB])\b/i);
  if (compact) {
    const num = parseFloat(compact[1].replace(',', '.'));
    const unit = compact[2].toUpperCase();
    const mult = unit === 'B' ? 1_000_000_000 : unit === 'M' ? 1_000_000 : 1_000;
    return Number.isFinite(num) ? Math.round(num * mult) : 0;
  }

  // Match plain integers with optional commas like "480,231 views"
  const digits = str.match(/(\d[\d,]{1,12})/);
  if (digits) {
    const parsed = parseInt(digits[1].replace(/,/g, ''), 10);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

export function formatCompactViews(count?: number | null): string {
  const n = typeof count === 'number' && Number.isFinite(count) ? count : 0;
  if (n <= 0) return '';
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1).replace(/\.0$/, '')}B views`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M views`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 100_000 ? 0 : 1).replace(/\.0$/, '')}K views`;
  return `${n} views`;
}

export function formatShortDuration(durationLabel?: string | null, durationSec?: number | null): string {
  if (typeof durationSec === 'number' && Number.isFinite(durationSec) && durationSec > 0) {
    const sec = Math.round(durationSec);
    if (sec < 60) return `${sec}s`;
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    return `${mins}:${String(rem).padStart(2, '0')}`;
  }
  const raw = String(durationLabel || '').trim();
  if (!raw || raw.toLowerCase() === 'live') return raw;
  // Convert "0:34" -> "34s"
  const m = raw.match(/^0?0:(\d{1,2})$/);
  if (m) return `${parseInt(m[1], 10)}s`;
  return raw;
}

/**
 * Formats clean monochrome card metadata (e.g., `"480K views · 34s"`).
 */
export function formatMonochromeVideoMetrics(video: {
  viewCount?: number;
  viewsLabel?: string;
  durationSec?: number;
  durationLabel?: string;
}): string {
  const parsedViews = parseCompactViewCount(video.viewCount ?? video.viewsLabel);
  const viewsPart = parsedViews > 0 ? formatCompactViews(parsedViews) : '';
  const durPart = formatShortDuration(video.durationLabel, video.durationSec);
  return [viewsPart, durPart].filter(Boolean).join(' · ');
}

export interface ViralRelevanceFilterOptions {
  minRelevanceScore?: number; // Default 7 (hard-drop < 7)
  minPassingCount?: number; // Default 2 for Copilot (Empty-Over-Garbage rule), 1 for Radar
  preferredMinViews?: number; // Default 100_000
  fallbackMinViews?: number; // Default 25_000
  seenKeys?: Iterable<string>;
  limit?: number;
}

export interface ViralRelevanceFilterResult<T extends DiscoverableVideoCandidate> {
  videos: T[];
  droppedRelevanceCount: number;
  droppedSeenCount: number;
  droppedDuplicateCount: number;
  omittedForLowQuality: boolean;
}

/**
 * Deduplicates candidates by canonical URL/ID, excludes already-seen videos,
 * enforces the strict AI relevance threshold (default >= 7/10), prioritizes
 * viral traction (100K+ preferred, graceful step-down to 25K+ for micro-niches),
 * and enforces the Empty-Over-Garbage rule when fewer than `minPassingCount` pass.
 */
export function rankAndFilterViralVideos<T extends DiscoverableVideoCandidate>(
  candidates: T[],
  options: ViralRelevanceFilterOptions = {}
): ViralRelevanceFilterResult<T> {
  const minRelevanceScore = options.minRelevanceScore ?? 7;
  const minPassingCount = options.minPassingCount ?? 2;
  const preferredMinViews = options.preferredMinViews ?? 100_000;
  const fallbackMinViews = options.fallbackMinViews ?? 25_000;
  const limit = options.limit ?? 8;

  const seenSet = new Set<string>();
  if (options.seenKeys) {
    for (const k of options.seenKeys) {
      const trimmed = String(k || '').trim();
      const norm = trimmed.includes('://') ? normalizeCanonicalVideoUrl(trimmed) : trimmed;
      if (norm) seenSet.add(norm);
    }
  }

  const batchKeys = new Set<string>();
  let droppedSeenCount = 0;
  let droppedDuplicateCount = 0;
  let droppedRelevanceCount = 0;

  const eligible: Array<{ item: T; views: number; rel: number }> = [];

  for (const item of candidates) {
    const key = extractCanonicalVideoKey(item);
    if (key) {
      if (seenSet.has(key)) {
        droppedSeenCount += 1;
        continue;
      }
      if (batchKeys.has(key)) {
        droppedDuplicateCount += 1;
        continue;
      }
      batchKeys.add(key);
    }

    const rel = typeof item.relevanceScore === 'number' && Number.isFinite(item.relevanceScore)
      ? item.relevanceScore
      : 0;
    if (rel < minRelevanceScore) {
      droppedRelevanceCount += 1;
      continue;
    }

    const views = parseCompactViewCount(item.viewCount ?? item.viewsLabel);
    eligible.push({ item, views, rel });
  }

  // Tiered viral traction sorting:
  // Tier A: >= 100K views (preferred)
  // Tier B: >= 25K views (micro-niche fallback)
  // Tier C: known views < 25K or unknown views (0) — kept only if needed to satisfy limit after A & B
  const tierA = eligible.filter((e) => e.views >= preferredMinViews);
  const tierB = eligible.filter((e) => e.views >= fallbackMinViews && e.views < preferredMinViews);
  const tierC = eligible.filter((e) => e.views < fallbackMinViews);

  const sortByQualityAndViews = (
    a: { views: number; rel: number },
    b: { views: number; rel: number }
  ) => {
    // Combine relevance + log traction so a 10/10 400K video beats a 7/10 50K video
    const scoreA = a.rel * 10 + (a.views > 0 ? Math.log10(a.views) * 4 : 0);
    const scoreB = b.rel * 10 + (b.views > 0 ? Math.log10(b.views) * 4 : 0);
    if (Math.abs(scoreB - scoreA) > 0.25) return scoreB - scoreA;
    return b.views - a.views;
  };

  tierA.sort(sortByQualityAndViews);
  tierB.sort(sortByQualityAndViews);
  tierC.sort(sortByQualityAndViews);

  // If we have strong viral hits in Tier A/B, prefer them cleanly before any low-view fallback
  let ordered: Array<{ item: T; views: number; rel: number }>;
  if (tierA.length >= limit) {
    ordered = tierA;
  } else if (tierA.length + tierB.length >= Math.min(limit, minPassingCount)) {
    ordered = [...tierA, ...tierB];
    // Top up with high-relevance (>= 8) items without view counts only if still under limit
    if (ordered.length < limit) {
      const highRelFallback = tierC.filter((e) => e.views === 0 && e.rel >= 8);
      ordered = [...ordered, ...highRelFallback];
    }
  } else {
    // Micro-niche fallback: include Tier A -> Tier B -> Tier C (still strictly >= minRelevanceScore)
    ordered = [...tierA, ...tierB, ...tierC];
  }

  const finalList = ordered.slice(0, limit).map((e) => e.item);

  // Empty-Over-Garbage Rule
  if (finalList.length < minPassingCount) {
    return {
      videos: [],
      droppedRelevanceCount,
      droppedSeenCount,
      droppedDuplicateCount,
      omittedForLowQuality: true,
    };
  }

  return {
    videos: finalList,
    droppedRelevanceCount,
    droppedSeenCount,
    droppedDuplicateCount,
    omittedForLowQuality: false,
  };
}

/* -------------------------------------------------------------------------- */
/* Video Radar Anti-Repeat Seen Memory & Cache Key / Discovery Angle Rotation */
/* -------------------------------------------------------------------------- */

export const RADAR_SEEN_STORAGE_KEY = 'youtumax_video_radar_seen_v1';
export const MAX_RADAR_SEEN_VIDEOS = 500;

export type RadarSortMode = 'breakout-outliers' | 'most-viewed-30d' | 'trending-7d' | 'high-retention';
export type RadarTimeWindow = '7d' | '30d' | '90d' | 'all';

export const RADAR_ROTATION_SCHEDULE: Array<{
  sortMode: RadarSortMode;
  timeWindow: RadarTimeWindow;
  label: string;
  queryModifier: string;
}> = [
  {
    sortMode: 'breakout-outliers',
    timeWindow: '30d',
    label: 'Breakout Outliers',
    queryModifier: 'viral',
  },
  {
    sortMode: 'most-viewed-30d',
    timeWindow: '30d',
    label: 'Most Viewed (30d)',
    queryModifier: 'best hooks',
  },
  {
    sortMode: 'trending-7d',
    timeWindow: '7d',
    label: 'Trending (7d)',
    queryModifier: 'trending',
  },
  {
    sortMode: 'high-retention',
    timeWindow: '90d',
    label: 'High-Retention Formats',
    queryModifier: 'editing breakdown',
  },
];

export function getRotatedDiscoveryAngle(refreshSeed = 0, explicitSort?: RadarSortMode) {
  if (explicitSort) {
    const match = RADAR_ROTATION_SCHEDULE.find((s) => s.sortMode === explicitSort);
    if (match) return match;
  }
  const idx = Math.abs(Math.floor(refreshSeed)) % RADAR_ROTATION_SCHEDULE.length;
  return RADAR_ROTATION_SCHEDULE[idx];
}

/**
 * Builds a deterministic Radar cache key that always rotates across platform,
 * sortMode, timeWindow, page, and refreshSeed so refreshes never return stale copies.
 */
export function buildRadarCacheKey(params: {
  query: string;
  platform?: string;
  formatStyle?: string;
  sortMode?: string;
  timeWindow?: string;
  page?: number;
  refreshSeed?: number;
}): string {
  const q = String(params.query || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const platform = String(params.platform || 'all').trim().toLowerCase();
  const formatStyle = String(params.formatStyle || 'all').trim().toLowerCase();
  const sortMode = String(params.sortMode || 'breakout-outliers').trim().toLowerCase();
  const timeWindow = String(params.timeWindow || '30d').trim().toLowerCase();
  const page = Math.max(0, Math.floor(params.page ?? 0));
  const refreshSeed = Math.max(0, Math.floor(params.refreshSeed ?? 0));
  return `radar:v2:${platform}:${formatStyle}:${sortMode}:${timeWindow}:p${page}:s${refreshSeed}:${q}`;
}

/**
 * Returns real YouTube `&sp=` filter parameter tokens to rotate sort/date windows on refresh.
 * - Shorts (<4min) + Relevance: EgIQAQ%253D%253D (Video) / EgQQARgB (Video <4min)
 * - This month + View count: CAMSAhAB / CAMSBAgEEAE%3D
 * - This week + View count: CAMSBAgDEAE%3D
 */
export function resolveYouTubeSpParam(
  sortMode: RadarSortMode,
  timeWindow: RadarTimeWindow,
  formatMode: 'shorts' | 'longform' | 'mixed'
): string {
  if (formatMode === 'shorts') {
    if (timeWindow === '7d' || sortMode === 'trending-7d') {
      // Video + This week + <4 min
      return 'EgYIAxABGAE%3D';
    }
    if (sortMode === 'most-viewed-30d') {
      // Sort by view count + This month + Video
      return 'CAMSBAgEEAE%3D';
    }
    if (sortMode === 'high-retention') {
      // Sort by view count + Video + <4 min
      return 'CAMSBggBEAEYAQ%3D%3D';
    }
    // Default Shorts: Video + <4 min + This month
    return 'EgYIBBABGAE%3D';
  }

  if (timeWindow === '7d' || sortMode === 'trending-7d') {
    // Video + This week + Sort by view count
    return 'CAMSBAgDEAE%3D';
  }
  if (sortMode === 'most-viewed-30d') {
    // Video + This month + Sort by view count
    return 'CAMSBAgEEAE%3D';
  }
  if (sortMode === 'high-retention') {
    // Video + Sort by view count
    return 'CAMSAhAB';
  }
  // Breakout outliers: Video + This month
  return 'EgQIBBAB';
}

/**
 * Merges newly shown canonical video keys into seen history, preserving recency
 * (newest at the end) and capping at `cap` (default 500) to avoid unbounded storage growth.
 */
export function mergeSeenVideoKeys(
  existing: string[],
  newlyShown: string[],
  cap = MAX_RADAR_SEEN_VIDEOS
): string[] {
  const ordered: string[] = [];
  const seen = new Set<string>();

  for (const raw of [...existing, ...newlyShown]) {
    const trimmed = String(raw || '').trim();
    const key = trimmed.includes('://') ? normalizeCanonicalVideoUrl(trimmed) : trimmed;
    if (!key) continue;
    if (seen.has(key)) {
      const idx = ordered.indexOf(key);
      if (idx >= 0) ordered.splice(idx, 1);
    }
    seen.add(key);
    ordered.push(key);
  }

  if (ordered.length > cap) {
    return ordered.slice(ordered.length - cap);
  }
  return ordered;
}

/* -------------------------------------------------------------------------- */
/* Smart Video Search Query Decomposition, 2-Stage Rescue & Reply Action Guard */
/* -------------------------------------------------------------------------- */

export interface VideoSearchDecompositionInput {
  message: string;
  extractedQuery?: string;
  personalHandles?: string[];
  brandNames?: string[];
  platformHint?: string;
  isDiscoveryMode?: boolean;
  uiLanguage?: UiLanguage | string | null;
}

export interface VideoSearchRetryChip {
  id: string;
  label: string;
  prompt: string;
}

export interface VideoSearchDecompositionResult {
  primaryQueries: string[];
  fallbackQueries: string[];
  platformLabel: string;
  suggestedRetryChips: VideoSearchRetryChip[];
}

const VIDEO_SEARCH_STOPWORDS = new Set([
  // English
  'the', 'a', 'an', 'for', 'in', 'on', 'of', 'with', 'to', 'and', 'or', 'that', 'this',
  'these', 'those', 'some', 'about', 'around', 'like', 'how', 'what', 'are', 'is', 'my',
  'our', 'your', 'me', 'find', 'search', 'look', 'into', 'pull', 'discover', 'show',
  'fetch', 'get', 'recommend', 'give', 'please', 'can', 'you', 'could', 'want', 'need',
  'live', 'real', 'playable', 'viral', 'trending', 'breakout', 'fresh', 'new', 'top',
  'best', 'high', 'retention', 'exact', 'idea', 'fit', 'matching', 'match', 'right',
  'now', 'videos', 'video', 'examples', 'example', 'references', 'reference', 'clips',
  'clip', 'instagram', 'tiktok', 'youtube', 'reels', 'reel', 'shorts', 'short', 'account',
  'channel', 'brand', 'workflow', 'style', 'styles',
  // German (folded)
  'finde', 'suche', 'zeig', 'zeige', 'mir', 'gib', 'bitte', 'virale', 'viralen', 'virales',
  'beste', 'besten', 'neue', 'neuen', 'uber', 'fur', 'mit', 'von', 'der', 'die', 'das',
  'ein', 'eine', 'einen', 'auf', 'und', 'oder', 'beispiele', 'beispiel', 'trendende',
  // Romanian (folded)
  'gaseste', 'gaseste-mi', 'cauta', 'arata', 'arata-mi', 'da-mi', 'mie', 'despre', 'pentru',
  'din', 'sau', 'cele', 'mai', 'bune', 'clipuri', 'videoclipuri', 'exemple', 'referinte',
  'te', 'rog', 'niste', 'cateva', 'care', 'sunt', 'pe',
  // Spanish (folded)
  'encuentra', 'encuentrame', 'busca', 'buscame', 'muestra', 'muestrame', 'dame', 'sobre',
  'para', 'con', 'los', 'las', 'unos', 'unas', 'del', 'por', 'favor', 'virales', 'mejores',
  'ejemplos', 'referencias', 'en', 'de',
  // French (folded)
  'trouve', 'trouve-moi', 'cherche', 'montre', 'montre-moi', 'donne', 'donne-moi', 'des',
  'les', 'une', 'sur', 'pour', 'avec', 'dans', 'par', 'viraux', 'meilleurs', 'meilleures',
  'exemples', 'references', 'tendance', 'quelques',
  // Italian (folded)
  'trova', 'trovami', 'cerca', 'mostra', 'mostrami', 'dammi', 'per', 'con', 'degli', 'delle',
  'dei', 'nel', 'nella', 'virali', 'migliori', 'esempi', 'riferimenti', 'alcuni', 'su', 'di',
  // Portuguese (folded)
  'encontre', 'encontra', 'busque', 'procure', 'mostre', 'me', 'sobre', 'para', 'com', 'nos',
  'nas', 'dos', 'das', 'uns', 'umas', 'virais', 'melhores', 'exemplos', 'referencias', 'em',
  // Russian (folded)
  'найди', 'поищи', 'покажи', 'дай', 'подбери', 'мне', 'про', 'о', 'об', 'для', 'на', 'в',
  'во', 'по', 'из', 'с', 'со', 'и', 'или', 'как', 'что', 'это', 'эти', 'вирусные', 'вирусных',
  'вирусное', 'виральные', 'виральных', 'трендовые', 'трендовых', 'популярные', 'популярных',
  'лучшие', 'лучших', 'новые', 'новых', 'свежие', 'свежих', 'видео', 'ролики', 'роликов',
  'ролик', 'клипы', 'клипов', 'рилс', 'рилсы', 'рилсов', 'шортс', 'шортсы', 'тикток',
  'инстаграм', 'инстаграме', 'ютуб', 'ютубе', 'примеры', 'примеров', 'референсы', 'референсов',
  'пожалуйста', 'можешь', 'можно', 'нужны', 'нужно',
]);

const RETRY_CHIP_TEMPLATES: Readonly<
  Record<UiLanguage, { labelPrefix: string; prompt: (platform: string, query: string) => string }>
> = {
  en: {
    labelPrefix: 'Search',
    prompt: (platform, query) => `Find live playable ${platform} for ${query}`,
  },
  de: {
    labelPrefix: 'Suche',
    prompt: (platform, query) => `Finde aktuelle ${platform}-Beispiele zu ${query}`,
  },
  ro: {
    labelPrefix: 'Caută',
    prompt: (platform, query) => `Găsește ${platform} reale și relevante despre ${query}`,
  },
  es: {
    labelPrefix: 'Buscar',
    prompt: (platform, query) => `Encuentra ${platform} reales sobre ${query}`,
  },
  fr: {
    labelPrefix: 'Rechercher',
    prompt: (platform, query) => `Trouve des ${platform} réels sur ${query}`,
  },
  it: {
    labelPrefix: 'Cerca',
    prompt: (platform, query) => `Trova ${platform} reali su ${query}`,
  },
  pt: {
    labelPrefix: 'Buscar',
    prompt: (platform, query) => `Encontre ${platform} reais sobre ${query}`,
  },
  ru: {
    labelPrefix: 'Поиск',
    prompt: (platform, query) => `Найди актуальные ${platform} про ${query}`,
  },
};

function detectSearchPromptLanguage(
  rawText: string,
  uiLanguage?: UiLanguage | string | null
): UiLanguage {
  if (uiLanguage) return normalizeUiLanguage(uiLanguage);
  const folded = foldForMatch(String(rawText || '').trim());
  if (/[\u0400-\u04FF]/.test(folded)) return 'ru';
  if (/(?<![\p{L}\p{N}])(?:finde|zeig\s+mir|suche\s+mir|beispiele|fur\s+mich)(?![\p{L}\p{N}])/iu.test(folded)) {
    return 'de';
  }
  if (/(?<![\p{L}\p{N}])(?:gaseste|cauta|despre|clipuri|videoclipuri|arata-mi)(?![\p{L}\p{N}])/iu.test(folded)) {
    return 'ro';
  }
  if (/(?<![\p{L}\p{N}])(?:encuentra|buscame|muestrame|ejemplos|virales)(?![\p{L}\p{N}])/iu.test(folded)) {
    return 'es';
  }
  if (/(?<![\p{L}\p{N}])(?:trouve|cherche|montre-moi|viraux|exemples)(?![\p{L}\p{N}])/iu.test(folded)) {
    return 'fr';
  }
  if (/(?<![\p{L}\p{N}])(?:trovami|mostrami|virali|esempi|migliori)(?![\p{L}\p{N}])/iu.test(folded)) {
    return 'it';
  }
  if (/(?<![\p{L}\p{N}])(?:encontre|busque|virais|melhores|exemplos)(?![\p{L}\p{N}])/iu.test(folded)) {
    return 'pt';
  }
  return 'en';
}

function escapeRegExpForSanitize(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function clampQueryWords(words: string[], minWords = 2, maxWords = 4): string {
  const cleaned = words
    .map((w) => w.trim().toLowerCase())
    .filter((w) => w.length >= 2);
  const sliced = cleaned.slice(0, maxWords);
  if (sliced.length >= minWords) return sliced.join(' ');
  return '';
}

function sanitizeVideoPromptText(
  rawText: string,
  personalHandles: string[] = [],
  brandNames: string[] = []
): string[] {
  let txt = String(rawText || '').trim();
  if (!txt) return [];

  // Strip URLs and @handles
  txt = txt.replace(/https?:\/\/\S+/gi, ' ');
  txt = txt.replace(/@[A-Za-z0-9._-]+/g, ' ');

  // Strip explicit personal handles and brand names (including dotted/spaced variants like revenco.films)
  const blockTerms = new Set<string>();
  for (const h of [...personalHandles, ...brandNames]) {
    const clean = String(h || '')
      .replace(/^@+/, '')
      .trim()
      .toLowerCase();
    if (!clean || clean === 'creator studio' || clean === 'yourhandle' || clean === 'there') {
      continue;
    }
    blockTerms.add(clean);
    const firstSegment = clean.split(/[._\s-]+/)[0];
    if (
      firstSegment &&
      firstSegment.length >= 4 &&
      !['studio', 'creator', 'media', 'films', 'video', 'fitness'].includes(firstSegment)
    ) {
      blockTerms.add(firstSegment);
    }
  }

  for (const term of blockTerms) {
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExpForSanitize(term)}(?![\\p{L}\\p{N}])`, 'giu');
    txt = txt.replace(re, ' ');
  }

  // Strip natural-language counts ("4", "10+") and filler command prefixes
  txt = txt.replace(/(?<![\p{L}\p{N}])\d+\s*\+?(?![\p{L}\p{N}])/gu, ' ');
  txt = txt.replace(/[^\p{L}\p{N}\s-]/gu, ' ');

  const tokens = txt
    .split(/\s+/)
    .map((t) => t.trim().toLowerCase())
    .filter((t) => {
      if (t.length < 2) return false;
      const foldedToken = foldForMatch(t);
      return !VIDEO_SEARCH_STOPWORDS.has(t) && !VIDEO_SEARCH_STOPWORDS.has(foldedToken);
    });

  const deduped: string[] = [];
  for (const t of tokens) {
    if (!deduped.includes(t)) deduped.push(t);
  }
  return deduped;
}

/**
 * Sanitizes natural-language user prompts and strips personal handles/brands
 * into 2–3 crisp, high-hit 2–4 word search queries + 1–2 broader fallback queries
 * and clickable 1-click retry search chips (localized across all 8 launch languages).
 */
export function sanitizeAndDecomposeVideoSearchQueries(
  input: VideoSearchDecompositionInput
): VideoSearchDecompositionResult {
  const handles = input.personalHandles || [];
  const brands = input.brandNames || [];
  const resolvedLang = detectSearchPromptLanguage(
    `${input.message || ''} ${input.extractedQuery || ''}`,
    input.uiLanguage
  );

  const combinedMeta = foldForMatch(`${input.message || ''} ${input.platformHint || ''}`).toLowerCase();
  const isTikTok = /(?<![\p{L}\p{N}])(?:tiktok|тик[- ]?ток\p{L}*)(?![\p{L}\p{N}])/iu.test(combinedMeta);
  const isInstagram = /(?<![\p{L}\p{N}])(?:instagram|reels?|инстаграм\p{L}*|рилс\p{L}*)(?![\p{L}\p{N}])/iu.test(combinedMeta);
  const isYtShorts = /(?<![\p{L}\p{N}])(?:youtube\s*shorts?|yt\s*shorts?|shorts|ютуб\s*шортс\p{L}*|шортс\p{L}*)(?![\p{L}\p{N}])/iu.test(combinedMeta);
  const isYouTube = /(?<![\p{L}\p{N}])(?:youtube|ютуб\p{L}*)(?![\p{L}\p{N}])/iu.test(combinedMeta);

  const platformLabel = isTikTok
    ? 'TikTok'
    : isInstagram
      ? 'Instagram Reels'
      : isYtShorts
        ? 'YouTube Shorts'
        : isYouTube
          ? 'YouTube'
          : 'Instagram Reels';

  const formatSuffix = isTikTok
    ? 'tiktok'
    : isYtShorts
      ? 'shorts'
      : isYouTube && !isInstagram
        ? 'edits'
        : 'reels';

  const extractedTokens = sanitizeVideoPromptText(input.extractedQuery || '', handles, brands);
  const messageTokens = sanitizeVideoPromptText(input.message || '', handles, brands);

  // Combine extracted topic tokens first, then message topic tokens
  const mergedTokens: string[] = [];
  for (const t of [...extractedTokens, ...messageTokens]) {
    if (!mergedTokens.includes(t)) mergedTokens.push(t);
  }

  const primarySet = new Set<string>();
  const addPrimary = (q: string) => {
    const clean = q.trim();
    if (!clean) return;
    const wc = clean.split(/\s+/).length;
    if (wc >= 2 && wc <= 4) primarySet.add(clean);
  };

  if (mergedTokens.length >= 3) {
    addPrimary(clampQueryWords([mergedTokens[0], mergedTokens[1], mergedTokens[2]], 2, 3));
    addPrimary(clampQueryWords([mergedTokens[0], mergedTokens[1], formatSuffix], 2, 4));
    addPrimary(clampQueryWords([mergedTokens[1], mergedTokens[2], 'b-roll'], 2, 4));
  } else if (mergedTokens.length === 2) {
    addPrimary(clampQueryWords([mergedTokens[0], mergedTokens[1], formatSuffix], 2, 4));
    addPrimary(clampQueryWords([mergedTokens[0], mergedTokens[1], 'edits'], 2, 4));
    addPrimary(clampQueryWords([mergedTokens[0], 'storytelling', formatSuffix], 2, 4));
  } else if (mergedTokens.length === 1) {
    addPrimary(`${mergedTokens[0]} ${formatSuffix}`);
    addPrimary(`${mergedTokens[0]} visual hooks`);
    addPrimary(`${mergedTokens[0]} b-roll edits`);
  } else {
    addPrimary(`cinematic storytelling ${formatSuffix}`);
    addPrimary('solo filmmaking b-roll');
    addPrimary('visual hook edits');
  }

  const primaryQueries = Array.from(primarySet).slice(0, 3);

  // Build 1-2 broader fallback queries (drop hyper-specific adjectives, keep strongest niche terms)
  const fallbackSet = new Set<string>();
  const addFallback = (q: string) => {
    const clean = q.trim();
    if (!clean || primarySet.has(clean)) return;
    const wc = clean.split(/\s+/).length;
    if (wc >= 2 && wc <= 4) fallbackSet.add(clean);
  };

  if (mergedTokens.length >= 2) {
    addFallback(`${mergedTokens[0]} ${formatSuffix}`);
    addFallback(`${mergedTokens[mergedTokens.length - 1]} ${formatSuffix}`);
    addFallback(`${mergedTokens[0]} hooks`);
  } else if (mergedTokens.length === 1) {
    addFallback(`${mergedTokens[0]} pacing`);
    addFallback(`${mergedTokens[0]} storytelling`);
  } else {
    addFallback(`creative ${formatSuffix}`);
    addFallback('short form hooks');
  }

  const fallbackQueries = Array.from(fallbackSet).slice(0, 2);
  if (fallbackQueries.length === 0) {
    fallbackQueries.push(`storytelling ${formatSuffix}`);
  }

  const chipSeeds = [...primaryQueries, ...fallbackQueries].filter(Boolean);
  const uniqueChipSeeds: string[] = [];
  for (const s of chipSeeds) {
    if (!uniqueChipSeeds.includes(s)) uniqueChipSeeds.push(s);
    if (uniqueChipSeeds.length >= 3) break;
  }

  const chipTemplate = RETRY_CHIP_TEMPLATES[resolvedLang] || RETRY_CHIP_TEMPLATES.en;
  const suggestedRetryChips: VideoSearchRetryChip[] = uniqueChipSeeds.map((query, idx) => ({
    id: `retry-search-${idx + 1}`,
    label: `${chipTemplate.labelPrefix}: ${query}`,
    prompt: chipTemplate.prompt(platformLabel, query),
  }));

  return {
    primaryQueries,
    fallbackQueries,
    platformLabel,
    suggestedRetryChips,
  };
}

export interface TwoStageVideoDiscoveryOptions<T extends DiscoverableVideoCandidate> {
  primaryQueries: string[];
  fallbackQueries: string[];
  searchFn: (query: string, pass: 1 | 2) => Promise<T[]>;
  scoreFn: (candidates: T[], topic: string, pass: 1 | 2) => Promise<T[]>;
  seenKeys?: Iterable<string>;
  limit?: number;
  pass1MinScore?: number;
  pass1MinPassingCount?: number;
  pass1FallbackMinViews?: number;
  pass2MinScore?: number;
  pass2MinPassingCount?: number;
  pass2FallbackMinViews?: number;
}

export interface TwoStageVideoDiscoveryResult<T extends DiscoverableVideoCandidate> {
  videos: T[];
  passUsed: 1 | 2 | 'none';
  pass1CandidateCount: number;
  pass1PassingCount: number;
  pass2Triggered: boolean;
  queriesUsed: string[];
}

/**
 * Executes a 2-stage live video discovery rescue loop:
 * - Pass 1 runs crisp decomposed queries and applies the strict relevance gate (score >= 7).
 * - If Pass 1 yields < 2 surviving candidates, Pass 2 automatically broadens queries
 *   with a stepped-down threshold (score >= 6, view floor 10K+) before returning empty.
 */
export async function runTwoStageVideoDiscovery<T extends DiscoverableVideoCandidate>(
  opts: TwoStageVideoDiscoveryOptions<T>
): Promise<TwoStageVideoDiscoveryResult<T>> {
  const limit = opts.limit ?? 4;
  const pass1MinScore = opts.pass1MinScore ?? 7;
  const pass1MinPassingCount = opts.pass1MinPassingCount ?? 2;
  const pass1FallbackMinViews = opts.pass1FallbackMinViews ?? 25_000;
  const pass2MinScore = opts.pass2MinScore ?? 6;
  const pass2MinPassingCount = opts.pass2MinPassingCount ?? 2;
  const pass2FallbackMinViews = opts.pass2FallbackMinViews ?? 10_000;

  const queriesUsed: string[] = [];
  const p1Queries = opts.primaryQueries.filter(Boolean).slice(0, 3);
  queriesUsed.push(...p1Queries);

  const p1Batches = await Promise.all(
    p1Queries.map((q) => opts.searchFn(q, 1).catch(() => [] as T[]))
  );

  const dedupedPass1: T[] = [];
  const seenBatchKeys = new Set<string>();
  for (const batch of p1Batches) {
    for (const item of batch) {
      const k = extractCanonicalVideoKey(item);
      if (k && seenBatchKeys.has(k)) continue;
      if (k) seenBatchKeys.add(k);
      dedupedPass1.push(item);
    }
  }

  const primaryTopic = p1Queries[0] || '';
  const scoredPass1 =
    dedupedPass1.length > 0
      ? await opts.scoreFn(dedupedPass1, primaryTopic, 1).catch(() => dedupedPass1)
      : [];

  const pass1Filtered = rankAndFilterViralVideos(scoredPass1, {
    minRelevanceScore: pass1MinScore,
    minPassingCount: pass1MinPassingCount,
    preferredMinViews: 100_000,
    fallbackMinViews: pass1FallbackMinViews,
    seenKeys: opts.seenKeys,
    limit,
  });

  if (pass1Filtered.videos.length >= pass1MinPassingCount) {
    return {
      videos: pass1Filtered.videos,
      passUsed: 1,
      pass1CandidateCount: dedupedPass1.length,
      pass1PassingCount: pass1Filtered.videos.length,
      pass2Triggered: false,
      queriesUsed,
    };
  }

  // Pass 2 automatic broader rescue when Pass 1 returns < 2 surviving candidates
  const p2Queries = opts.fallbackQueries.filter(Boolean).slice(0, 2);
  queriesUsed.push(...p2Queries);

  const p2Batches = await Promise.all(
    p2Queries.map((q) => opts.searchFn(q, 2).catch(() => [] as T[]))
  );

  const dedupedPass2Only: T[] = [];
  for (const batch of p2Batches) {
    for (const item of batch) {
      const k = extractCanonicalVideoKey(item);
      if (k && seenBatchKeys.has(k)) continue;
      if (k) seenBatchKeys.add(k);
      dedupedPass2Only.push(item);
    }
  }

  const fallbackTopic = p2Queries[0] || primaryTopic;
  const scoredPass2Only =
    dedupedPass2Only.length > 0
      ? await opts.scoreFn(dedupedPass2Only, fallbackTopic, 2).catch(() => dedupedPass2Only)
      : [];

  const combinedScored = [...scoredPass1, ...scoredPass2Only];
  const pass2Filtered = rankAndFilterViralVideos(combinedScored, {
    minRelevanceScore: pass2MinScore,
    minPassingCount: pass2MinPassingCount,
    preferredMinViews: 100_000,
    fallbackMinViews: pass2FallbackMinViews,
    seenKeys: opts.seenKeys,
    limit,
  });

  return {
    videos: pass2Filtered.videos,
    passUsed: pass2Filtered.videos.length > 0 ? 2 : 'none',
    pass1CandidateCount: dedupedPass1.length,
    pass1PassingCount: pass1Filtered.videos.length,
    pass2Triggered: true,
    queriesUsed,
  };
}

export interface CopilotReplyActionVisibility {
  showFooterActions: boolean;
  showNextMoves: boolean;
  allowAdaptToWorkflow: boolean;
}

const GENERIC_OR_ERROR_REPLY_PATTERNS: RegExp[] = [
  /^done\.?$/i,
  /^ok\.?$/i,
  /^stopped by you\.?$/i,
  /^ready whenever you want to iterate/i,
  /^unable to reach/i,
  /^something went wrong/i,
  /^could not (?:extract|complete|reach|connect|process)/i,
  /^no finalized draft in this thread yet/i,
  /^error:/i,
];

/**
 * Ensures error, stopped, empty, and zero-result fallback replies NEVER show
 * Save-to-Vault / Drop-on-Board / To-Script bars or "Adapt these to my workflow" NEXT MOVES.
 */
export function shouldShowCopilotReplyActions(params: {
  replyText?: string | null;
  hasError?: boolean;
  isErrorOrFallback?: boolean;
  wasStopped?: boolean;
  suppressActionCards?: boolean;
  proposedPreferencesCount?: number;
  discoveredVideosCount?: number;
  mutationsCount?: number;
  pendingConfirmationsCount?: number;
  videoSearchZeroResults?: boolean;
}): CopilotReplyActionVisibility {
  const trimmed = String(params.replyText || '').trim();
  const hasVideos = (params.discoveredVideosCount ?? 0) >= 2;
  const hasMutations = (params.mutationsCount ?? 0) > 0;
  const hasPending = (params.pendingConfirmationsCount ?? 0) > 0;
  const hasProposedPreferences = (params.proposedPreferencesCount ?? 0) > 0;

  if (params.hasError || params.wasStopped || params.suppressActionCards || hasProposedPreferences) {
    return {
      showFooterActions: false,
      showNextMoves: false,
      allowAdaptToWorkflow: false,
    };
  }

  if (!trimmed || trimmed.length < 30 || GENERIC_OR_ERROR_REPLY_PATTERNS.some((re) => re.test(trimmed))) {
    return {
      showFooterActions: false,
      showNextMoves: false,
      allowAdaptToWorkflow: false,
    };
  }

  if (params.isErrorOrFallback && !hasVideos && !hasMutations) {
    return {
      showFooterActions: false,
      showNextMoves: false,
      allowAdaptToWorkflow: false,
    };
  }

  if (hasPending && !hasMutations && !hasVideos) {
    return {
      showFooterActions: false,
      showNextMoves: false,
      allowAdaptToWorkflow: false,
    };
  }

  if (params.videoSearchZeroResults && !hasVideos) {
    // Only allow saving notes/scripts if the reply delivers real structured hook/angle breakdowns;
    // NEVER show NEXT MOVES / "Adapt these to my workflow" when 0 videos matched.
    const hasSubstantiveBreakdown =
      trimmed.length >= 160 && (/###\s+/m.test(trimmed) || /^\s*[-*]\s+\*\*/m.test(trimmed));
    return {
      showFooterActions: hasSubstantiveBreakdown,
      showNextMoves: false,
      allowAdaptToWorkflow: false,
    };
  }

  return {
    showFooterActions: true,
    showNextMoves: true,
    allowAdaptToWorkflow: true,
  };
}

