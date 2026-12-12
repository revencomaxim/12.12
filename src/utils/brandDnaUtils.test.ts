import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatBrandDnaSystemBlock,
  normalizeBrandIdentity,
  syncBrandIdentityToBrandProfile,
} from './brandDnaUtils.ts';
import type { BrandProfile } from '../types/aiBoard.ts';

const SAMPLE_BRAND: BrandProfile = {
  id: 'brand-main',
  name: 'Revenco Studio',
  handle: '@revenco.film',
  tagline: 'Darkroom storytelling',
  visualStyle: 'Moody tungsten',
  niche: 'Filmmaking & Visual Storytelling',
  avatarColor: '#E89D3C',
  socialLinks: {
    instagram: 'https://instagram.com/revenco.film',
    youtube: '',
    tiktok: '',
    linkedin: '',
    website: '',
  },
  voiceSummary: 'Calm authority',
  toneAttributes: ['Calm', 'Cinematic'],
  speakingStyle: 'Measured & direct',
  topPhrases: [],
  targetAudience: 'Filmmakers',
  coreOffer: 'LUT Pack',
  avoidRules: [],
  sampleScripts: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

test('normalizeBrandIdentity preserves explicit edits and falls back to brand & profile defaults', () => {
  const normalized = normalizeBrandIdentity(
    {
      brandName: '  Atlas Coffee Lab  ',
      positioning: 'Specialty home espresso simplified for busy founders',
    },
    {
      brandVoiceStyle: {
        toneAttributes: ['Crisp & tactile'],
        speakingCadence: 'Fast',
        targetAudience: 'Home baristas',
        coreOffer: 'Espresso Dial-In Guide',
        avoidRules: [],
      },
    },
    SAMPLE_BRAND
  );

  assert.equal(normalized.brandName, 'Atlas Coffee Lab');
  assert.equal(normalized.positioning, 'Specialty home espresso simplified for busy founders');
  assert.equal(normalized.visualVibe, 'Moody tungsten');
  assert.equal(normalized.targetAudience, 'Home baristas');
  assert.equal(normalized.coreOffers, 'Espresso Dial-In Guide');
  assert.equal(normalized.toneOfVoice, 'Calm authority');
});

test('syncBrandIdentityToBrandProfile updates brand profile fields cleanly', () => {
  const synced = syncBrandIdentityToBrandProfile(
    SAMPLE_BRAND,
    {
      brandName: 'Northlight Film',
      positioning: 'Solo commercial cinematography breakdowns',
      visualVibe: 'Warm amber highlights over slate shadows',
      targetAudience: 'Indie DPs & colorists',
      coreOffers: 'Color Grading Preset Pack, Lighting Workshop',
      toneOfVoice: 'Direct, tactical, cinematic',
    },
    '2026-12-10T00:00:00.000Z'
  );

  assert.equal(synced.name, 'Northlight Film');
  assert.equal(synced.tagline, 'Solo commercial cinematography breakdowns');
  assert.equal(synced.visualStyle, 'Warm amber highlights over slate shadows');
  assert.equal(synced.targetAudience, 'Indie DPs & colorists');
  assert.equal(synced.coreOffer, 'Color Grading Preset Pack, Lighting Workshop');
  assert.equal(synced.voiceSummary, 'Direct, tactical, cinematic');
  assert.equal(synced.updatedAt, '2026-12-10T00:00:00.000Z');
});

test('formatBrandDnaSystemBlock outputs structured Brand DNA instructions', () => {
  const block = formatBrandDnaSystemBlock(
    {
      brandIdentity: {
        brandName: 'YouTuMax Lab',
        positioning: 'High-retention video systems',
        visualVibe: 'High-contrast darkroom',
        targetAudience: 'Video creators',
        coreOffers: 'Creator OS',
        toneOfVoice: 'Punchy & clear',
      },
    },
    SAMPLE_BRAND
  );

  assert.match(block, /Brand Name: YouTuMax Lab/);
  assert.match(block, /Positioning: High-retention video systems/);
  assert.match(block, /Visual \/ Creative Vibe: High-contrast darkroom/);
  assert.match(block, /Target Audience: Video creators/);
  assert.match(block, /Core Offers \/ Products: Creator OS/);
  assert.match(block, /Tone of Voice: Punchy & clear/);
});
