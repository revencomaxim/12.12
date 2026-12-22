import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  CHATGPT_VS_DNA_DIFF,
  CREDIT_CALCULATOR_PRESETS,
  HERO_FORMAT_PREVIEWS,
  HERO_FORMAT_PREVIEW_ORDER,
  HERO_STORYBOARD_IMAGE_URL,
  LANDING_FAQ_ITEMS,
  PRODUCTION_SHELVES_SHOWCASE,
  recommendPlanForMonthlyReels,
} from './landingProofData.ts';
import { PUBLIC_PLANS, PUBLIC_TOOL_CREDIT_COSTS } from './publicPricingCatalog.ts';
import { CANONICAL_VIDEO_RADAR_FORMAT_IDS } from './videoRadarFormats.ts';
import { STUDIO_SHELF_CONFIGS, STUDIO_SHELF_ORDER } from './scriptStudioUtils.ts';

const ROOT_DIR = path.resolve(import.meta.dirname, '../..');

test('HeroFormatPreview data covers all 4 StudioCanvasLayoutMode outputs and references a < 40 KB local WebP still', () => {
  assert.deepEqual(HERO_FORMAT_PREVIEW_ORDER, [
    'talking_head',
    'shot_list',
    'hybrid_storyboard',
    'dual_role_script',
  ]);

  assert.ok((HERO_FORMAT_PREVIEWS.talking_head.talkingHeadBeats?.length ?? 0) >= 3);
  assert.ok((HERO_FORMAT_PREVIEWS.shot_list.shotListItems?.length ?? 0) >= 3);
  assert.ok((HERO_FORMAT_PREVIEWS.hybrid_storyboard.storyboardPairs?.length ?? 0) >= 3);
  assert.ok((HERO_FORMAT_PREVIEWS.dual_role_script.dualRoleLines?.length ?? 0) >= 3);

  assert.equal(HERO_FORMAT_PREVIEWS.shot_list.audioBadge, 'Music + SFX Only');
  assert.equal(HERO_FORMAT_PREVIEWS.shot_list.storyboardRefFrame?.imageUrl, HERO_STORYBOARD_IMAGE_URL);
  assert.equal(
    HERO_FORMAT_PREVIEWS.shot_list.storyboardRefFrame?.creditCost,
    PUBLIC_TOOL_CREDIT_COSTS.storyboardFrame
  );

  const imgPath = path.join(ROOT_DIR, 'public', HERO_STORYBOARD_IMAGE_URL.replace(/^\//, ''));
  assert.equal(fs.existsSync(imgPath), true, `${imgPath} must exist`);
  const stats = fs.statSync(imgPath);
  assert.ok(stats.size > 1000 && stats.size < 40 * 1024, `WebP still must be < 40 KB, got ${stats.size} bytes`);
});

test('CreditOutputCalculator recommends valid PUBLIC_PLANS tiers with exact 5 cr / 3 cr offset math', () => {
  assert.equal(CREDIT_CALCULATOR_PRESETS.length, 4);

  for (const preset of CREDIT_CALCULATOR_PRESETS) {
    const rec = recommendPlanForMonthlyReels(preset.reelsPerMonth);
    assert.ok(PUBLIC_PLANS[rec.recommendedTier], `invalid tier ${rec.recommendedTier}`);
    assert.equal(rec.baseCreditsNeeded, preset.reelsPerMonth * PUBLIC_TOOL_CREDIT_COSTS.expressAdapt);
    assert.equal(rec.offsetCreditsPerReel, PUBLIC_TOOL_CREDIT_COSTS.expressAdaptWithBreakdownOffset);
  }

  assert.equal(recommendPlanForMonthlyReels(4).recommendedTier, 'free');
  assert.equal(recommendPlanForMonthlyReels(8).recommendedTier, 'starter');
  assert.equal(recommendPlanForMonthlyReels(12).recommendedTier, 'pro');
  assert.equal(recommendPlanForMonthlyReels(30).recommendedTier, 'pro');
  assert.equal(recommendPlanForMonthlyReels(60).recommendedTier, 'studio');
  assert.equal(recommendPlanForMonthlyReels(100).recommendedTier, 'studio');
});

test('Production shelves showcase covers all 11 canonical VideoRadarFormatIds across the 4 Studio shelves with exact tab labels', () => {
  assert.deepEqual(
    PRODUCTION_SHELVES_SHOWCASE.map((s) => s.shelfId),
    STUDIO_SHELF_ORDER
  );

  const seenFormats = new Set<string>();
  for (const shelf of PRODUCTION_SHELVES_SHOWCASE) {
    const realShelf = STUDIO_SHELF_CONFIGS[shelf.shelfId];
    assert.deepEqual(
      shelf.tabs,
      realShelf.tabs.map((t) => t.label),
      `Shelf ${shelf.shelfId} tabs must match STUDIO_SHELF_CONFIGS`
    );
    assert.deepEqual(
      shelf.formats.map((f) => f.id),
      realShelf.formatIds,
      `Shelf ${shelf.shelfId} formats must match STUDIO_SHELF_CONFIGS`
    );
    for (const f of shelf.formats) {
      assert.equal(seenFormats.has(f.id), false, `Duplicate format ${f.id}`);
      seenFormats.add(f.id);
    }
  }

  assert.equal(seenFormats.size, CANONICAL_VIDEO_RADAR_FORMAT_IDS.length);
  for (const formatId of CANONICAL_VIDEO_RADAR_FORMAT_IDS) {
    assert.equal(seenFormats.has(formatId), true, `Missing canonical format ${formatId}`);
  }
});

test('ChatGptVsDnaDiff and Landing FAQ contain grounded Creator DNA contrast and zero banned buzzwords in YouTuMax marketing copy', () => {
  assert.ok(CHATGPT_VS_DNA_DIFF.genericLines.length >= 3);
  assert.ok(CHATGPT_VS_DNA_DIFF.dnaLines.length >= 3);
  assert.equal(LANDING_FAQ_ITEMS.length, 5);

  const marketingFiles = [
    'src/components/landing/LandingPage.tsx',
    'src/components/landing/HeroFormatPreview.tsx',
    'src/components/landing/ChatGptVsDnaDiff.tsx',
    'src/components/landing/CreditOutputCalculator.tsx',
  ];

  const universalForbidden: Array<[RegExp, string]> = [
    [/94%\s*hold/i, 'fabricated 94% hold metric'],
    [/7-day free trial/i, '7-day free trial claim'],
    [/22 Integrated Tools/i, 'AI-slop 22 Integrated Tools copy'],
    [/One calm studio/i, 'cliché One calm studio copy'],
    [/Built for clarity, not chaos/i, 'cliché Built for clarity, not chaos copy'],
    [/Build your 7-day plan in 60 seconds/i, 'removed 7-day plan copy'],
    [/\bsupercharge\b/i, 'buzzword supercharge'],
    [/\belevate\b/i, 'buzzword elevate'],
    [/\bseamless\b/i, 'buzzword seamless'],
    [/\bunleash\b/i, 'buzzword unleash'],
    [/\b10x\b/i, 'buzzword 10x'],
    [/\bunlock(?:s|ed|ing)?\b/i, 'buzzword unlock'],
    [/\bgame-?changer\b/i, 'buzzword game-changer'],
    [/\$\d/, 'USD price'],
    [/<canvas\b/i, 'heavy canvas element on landing page'],
    [/framer-motion/, 'framer-motion import in landing page'],
  ];

  for (const relPath of marketingFiles) {
    const src = fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');
    for (const [pattern, label] of universalForbidden) {
      assert.doesNotMatch(src, pattern, `${relPath} must not contain ${label}`);
    }
  }

  // Verify deleted fake legacy components stay deleted
  for (const legacyFile of [
    'src/components/landing/CreatorDnaHelix.tsx',
    'src/components/landing/VideoRadarShowcase.tsx',
    'src/components/landing/LandingSevenDayPreview.tsx',
  ]) {
    assert.equal(fs.existsSync(path.join(ROOT_DIR, legacyFile)), false, `${legacyFile} must be deleted`);
  }
});
