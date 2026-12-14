import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  detectVideoPlatformFromUrl,
  evaluateLinkExtractionReadiness,
  extractYouTubeVideoId,
  formatCanonicalDurationLabel,
  getLinkAnalysisStageLabel,
  hasGenuineSpokenTranscript,
  normalizeFixActionsDisplay,
  resolveCanonicalVideoDurationSec,
} from './videoAnalyzerLinkUtils.ts';
import {
  buildStagedScriptDraftFromReel,
  sanitizeForYouNicheSubtitle,
} from './reelToScriptDraft.ts';
import {
  deriveBoardCardTitleFromReply,
  extractStrategyNodesFromAssistantReply,
  mergeCleanBoardMentionAssets,
} from './aiBoardNodeActions.ts';
import { applyVisualKitToCarouselDeck } from './carouselFeaturesUtils.ts';
import { CAROUSEL_FONT_COMBINATIONS } from './carouselPhotoUtils.ts';
import { buildBlueprintNextMoveChips } from './copilotAgentUtils.ts';
import type { GlobalReelItem } from '../types/reelsFeed.ts';
import type { VideoAnalysisResult } from '../types/script.ts';
import type { CarouselDeck } from './carouselUtils.ts';

describe('Pass 5 — Video Analyzer anti-fabrication, platform routing & UI integrity', () => {
  it('detects YouTube, Instagram, and TikTok strictly by hostname and never leaks Bright Data copy on YouTube/TikTok', () => {
    assert.equal(detectVideoPlatformFromUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'youtube');
    assert.equal(detectVideoPlatformFromUrl('https://youtu.be/dQw4w9WgXcQ'), 'youtube');
    assert.equal(detectVideoPlatformFromUrl('https://www.instagram.com/reel/Cx12345/'), 'instagram');
    assert.equal(detectVideoPlatformFromUrl('https://www.tiktok.com/@creator/video/723456'), 'tiktok');
    assert.equal(detectVideoPlatformFromUrl('https://evil-youtube.com.attacker.test/watch?v=1'), 'other');

    assert.equal(extractYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ?t=12'), 'dQw4w9WgXcQ');
    assert.equal(extractYouTubeVideoId('https://www.youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');

    const ytStage = getLinkAnalysisStageLabel('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    const ttStage = getLinkAnalysisStageLabel('https://www.tiktok.com/@creator/video/723456');
    assert.match(ytStage, /YouTube/i);
    assert.doesNotMatch(ytStage, /Bright Data|Instagram/i);
    assert.match(ttStage, /TikTok/i);
    assert.doesNotMatch(ttStage, /Bright Data|Instagram/i);
  });

  it('hard-fails with HTTP 422 NO_MEDIA_EXTRACTED when 0 frames AND 0 genuine transcript were extracted', () => {
    assert.equal(
      hasGenuineSpokenTranscript({
        transcript: '',
        caption: 'No caption exposed publicly.',
        title: 'YouTube Reference (abc123)',
      }),
      false
    );
    const blocked = evaluateLinkExtractionReadiness({
      platform: 'youtube',
      extractedFrameCount: 0,
      hasTranscript: false,
    });
    assert.equal(blocked.ok, false);
    assert.equal(blocked.status, 422);
    assert.equal(blocked.code, 'NO_MEDIA_EXTRACTED');
    assert.match(blocked.error || '', /mp4|\.mov/i);

    const partial = evaluateLinkExtractionReadiness({
      platform: 'youtube',
      extractedFrameCount: 0,
      hasTranscript: true,
    });
    assert.equal(partial.ok, true);
    assert.equal(partial.analysisMode, 'transcript-only');
  });

  it('computes one canonical duration, accurate dynamic Fix Actions heading, and NLE-gated Resolve chips', () => {
    const mockAnalysis = {
      id: 'vid-1',
      fileName: 'sample.mp4',
      analyzedAt: new Date().toISOString(),
      videoDurationSec: 37.2,
      estimatedDuration: '0:25',
      blueprintSummary: {
        totalDurationSec: 25,
        totalCuts: 6,
        averageShotLengthSec: 4.1,
        hookCutsFirst3Sec: 2,
        pacingStyle: 'Tight',
        visualStyle: 'Dark obsidian',
        audioPace: 'Punchy',
      },
      scenes: [
        {
          sceneNumber: 1,
          sceneTitle: 'Opening Hook',
          startSec: 0,
          endSec: 3,
          durationSec: 3,
          keyframeSec: 1.5,
          shotSize: 'Medium',
          cameraAngle: 'Eye-Level',
          lensAndDepth: '35mm',
          cameraMovement: 'Static',
          whatHappens: 'Speaker hooks viewer',
          lightingAndColor: 'Soft key light',
          cutAndAudio: 'Hard cut',
          onScreenText: null,
          soloTip: 'Hold eye contact',
          setupGroup: 'Tripod / Locked',
        },
      ],
      shotByShot: [],
      summary: 'Test',
      overallScoreWhyItWorked: 'Strong hook',
      hookDeconstruction: {
        visualHook: 'Fast cut',
        spokenHook: 'Stop scrolling',
        onScreenTextStyle: 'Bold sans',
        audioAndSfxHook: 'Riser',
      },
      pacingAndEditing: 'Fast',
      brandAdaptationChecklist: [],
      adaptedIdeas: [],
    } as unknown as VideoAnalysisResult;

    const sec = resolveCanonicalVideoDurationSec(mockAnalysis);
    assert.equal(sec, 37);
    assert.equal(formatCanonicalDurationLabel(sec), '37s');
    assert.equal(formatCanonicalDurationLabel(95), '1:35');

    const twoFixes = normalizeFixActionsDisplay([
      'Tighten opening pause',
      'Tighten opening pause',
      'Add visual B-roll at 4s',
    ]);
    assert.equal(twoFixes.items.length, 2);
    assert.equal(twoFixes.headingLabel, 'Top 2 Fix Actions');

    const resolveChips = buildBlueprintNextMoveChips(mockAnalysis, 'DaVinci Resolve');
    const premiereChips = buildBlueprintNextMoveChips(mockAnalysis, 'Premiere Pro');
    assert.equal(resolveChips[2].label, 'Export Resolve Markers + Open Filming Mode');
    assert.equal(premiereChips[2].label, 'Open Filming Mode');
  });
});

describe('Pass 5 — VideoRadar niche hygiene & direct Script Studio staging', () => {
  it('strips legacy "& Growth Marketing" suffix and shows neutral prompt when niche is unset', () => {
    assert.equal(
      sanitizeForYouNicheSubtitle('Cinematography & Growth Marketing'),
      'Cinematography'
    );
    assert.equal(
      sanitizeForYouNicheSubtitle(''),
      'General Trending · Set your niche in Creator DNA'
    );
  });

  it('builds a real Markdown-stripped ScriptBlueprint draft directly from a saved/VideoRadar Reel', () => {
    const reel: GlobalReelItem = {
      shortcode: 'CxTEST99',
      creator_handle: 'filmmaker_alex',
      permalink: 'https://www.instagram.com/reel/CxTEST99/',
      title: '### **3 Lighting Tricks** That Fix Flat Footage',
      caption: '**Use backlight** to separate yourself from the wall.',
      views: 420_000,
      likes: 28_000,
      comments: 610,
      outlier_score: 6.4,
      engagement_rate: 6.8,
      posted_at: new Date().toISOString(),
      transcript: 'Stop putting your key light flat in front of your face. Move it 45 degrees off axis.',
      thumb_r2_url: null,
      video_r2_url: null,
      video_cached: false,
      last_stats_refresh_at: null,
    };

    const draft = buildStagedScriptDraftFromReel({
      reel,
      existingCount: 2,
    });
    assert.equal(draft.title, '3 Lighting Tricks That Fix Flat Footage');
    assert.doesNotMatch(draft.title, /###|\*\*/);
    assert.equal(draft.dayNumber, 3);
    assert.equal(draft.timeline.length, 4);
    assert.match(draft.timeline[0].spokenScript, /key light/i);
    assert.equal(draft.productionStage, 'scripted');
  });
});

describe('Pass 5 — AI Agent Board actions & Carousels Visual Kit sync', () => {
  it('derives descriptive card titles, extracts structured strategy nodes, and merges clean @ mentions', () => {
    const reply = `Here's your Q3 content strategy:
## 1. Authority Hook Series
- Open with a 2-second visual contrast
- Show the finished shot before explaining setup

## 2. Behind-the-Scenes Gear Audits
- Break down 1 lens choice per video

## 3. Case Study Reels
- Walk through a real client edit timeline`;

    const title = deriveBoardCardTitleFromReply(reply, 'Build my Q3 content strategy', 'My Workspace');
    assert.equal(title, 'Authority Hook Series');
    assert.doesNotMatch(title, /Draft$/);

    const mindmap = extractStrategyNodesFromAssistantReply(reply, 'Q3 Strategy');
    assert.ok(mindmap);
    assert.equal(mindmap.branches.length, 3);
    assert.match(mindmap.branches[0].title, /Authority Hook Series/);

    const merged = mergeCleanBoardMentionAssets(
      [
        { id: 'scr-1', type: 'script', title: '### **Hook Script 01**', subtitle: 'Draft' },
        { id: 'bad-1', type: 'script', title: 'script-agent-172341234', subtitle: 'Raw ID' },
      ],
      [
        {
          id: 'note:note-1',
          category: 'notes',
          subType: 'spark',
          subTypeLabel: 'Spark',
          label: 'B-Roll Shot List for Coffee Shop',
          insertToken: 'Note: B-Roll Shot List',
          preview: 'Wide establishing shot',
          contextText: 'Wide establishing shot',
        },
      ]
    );
    assert.equal(merged.length, 2);
    assert.equal(merged[0].title, 'Hook Script 01');
    assert.equal(merged[1].title, 'B-Roll Shot List for Coffee Shop');
  });

  it('syncs Headline Font, Body Font, Accent Font, Primary Color, and Secondary Color from Visual Kit', () => {
    const targetCombo = CAROUSEL_FONT_COMBINATIONS.find((c) => c.id === 'combo-bodoni-vogue')!;
    assert.ok(targetCombo);

    const deck: CarouselDeck = {
      id: 'deck-test-1',
      title: 'Visual Kit Sync Test',
      subtitle: 'Testing all fonts and colors',
      formatLabel: 'Story to Lesson',
      aspectRatio: '4:5',
      caption: 'Caption',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      slides: [
        {
          id: 's1',
          slideNumber: 1,
          role: 'Cover',
          headline: 'Test *Accent* Headline',
          bodyCopy: 'Supporting body copy here.',
          visualDirection: 'Dark frame',
          layoutCue: 'Bottom left',
        },
      ],
    };

    const synced = applyVisualKitToCarouselDeck(deck, {
      primaryAccentHex: '#10B981',
      secondaryAccentHex: '#38BDF8',
      fontPairingId: targetCombo.id,
      defaultAspectRatio: '4:5',
      defaultSlideCount: 5,
      scrimIntensity: 'balanced',
      watermarkHandle: '@studio_alex',
      showWatermark: true,
    });

    const layers = synced.slides[0].design!.textLayers;
    const headline = layers.find((l) => l.role === 'headline')!;
    const body = layers.find((l) => l.role === 'body')!;
    assert.equal(headline.fontFamily, targetCombo.headlineFont);
    assert.equal(headline.accentFontFamily, targetCombo.accentFont);
    assert.equal(headline.accentColor, '#10B981');
    assert.equal(body.fontFamily, targetCombo.bodyFont);
    assert.equal(body.accentFontFamily, targetCombo.accentFont);
    assert.equal(body.accentColor, '#38BDF8');
  });
});
