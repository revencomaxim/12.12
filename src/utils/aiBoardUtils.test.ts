import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { ReferenceVideoItem } from '../types/aiBoard';
import {
  BOARD_TEMPLATES,
  DEFAULT_OTTERCREW_BRAND_ID,
  SLASH_PROMPTS,
  TEMPLATE_CATEGORIES,
  createDefaultOtterCrewBrand,
  createStarterOtterCrewBoard,
  createStarterVaultItems,
} from '../data/aiBoardTemplates';
import {
  BOARD_GROUP_CARD_GAP,
  BOARD_GROUP_PAD_BOTTOM,
  BOARD_GROUP_PAD_TOP,
  BOARD_GROUP_PAD_X,
  BOARD_ZONE_GAP_X,
  applyInlineTriggerSelection,
  buildMindmapNodesAndEdges,
  computeBoardFitViewport,
  computeCanvasRenderEdges,
  convertBoardOutputToCarouselDeck,
  convertBoardOutputToScriptBlueprint,
  detectInlineTrigger,
  extractPlatformFromUrl,
  getGroupMemberNodeIds,
  instantiateBoardFromTemplate,
  reflowGroupAndMembers,
  resolveChatConnectedContext,
  sanitizeAiBoardForCloud,
  sanitizeBrandProfileForCloud,
  sanitizeVaultItemForCloud,
  snapCardIntoGroup,
} from './aiBoardUtils';

describe('Creator Studio default seeds & 60+ creator template catalog', () => {
  it('provides Creator Studio as the default brand with starter board and vault items', () => {
    const brand = createDefaultOtterCrewBrand();
    const board = createStarterOtterCrewBoard();
    const vault = createStarterVaultItems();

    assert.equal(brand.id, DEFAULT_OTTERCREW_BRAND_ID);
    assert.equal(brand.name, 'Creator Studio');
    assert.equal(brand.isDefault, true);
    assert.ok(brand.voiceSummary.length > 40);
    assert.equal(board.brandId, brand.id);
    assert.equal(board.groups.length, 2);
    assert.equal(board.edges.length, 2);
    assert.ok(vault.length >= 3);
  });

  it('includes at least 60 distinct creator templates across all 11 categories', () => {
    assert.ok(BOARD_TEMPLATES.length >= 60, `Expected >=60 templates, got ${BOARD_TEMPLATES.length}`);
    const ids = new Set(BOARD_TEMPLATES.map((t) => t.id));
    assert.equal(ids.size, BOARD_TEMPLATES.length);

    for (const cat of TEMPLATE_CATEGORIES) {
      const count = BOARD_TEMPLATES.filter((t) => t.category === cat).length;
      assert.ok(count >= 4, `Category ${cat} should have at least 4 templates, got ${count}`);
    }
    assert.ok(SLASH_PROMPTS.length >= 8);
  });
});

describe('Graph-driven AI Chat context assembly (direct edges, Group wiring, @mentions)', () => {
  it('automatically gathers all cards inside a wired Group and ignores unwired cards', () => {
    const brand = createDefaultOtterCrewBrand();
    const board = createStarterOtterCrewBoard();

    // Add an unwired loose card outside both groups
    board.nodes.push({
      id: 'node-unwired-loose',
      kind: 'note',
      title: 'Unwired Secret Note',
      x: 1200,
      y: 900,
      width: 280,
      height: 140,
      zIndex: 9,
      accentColor: '#EF4444',
      content: 'Should NOT be included unless wired or @mentioned.',
      createdAt: board.createdAt,
      updatedAt: board.updatedAt,
    });

    const inspGroup = board.groups.find((g) => g.id === 'grp-inspiration')!;
    const members = getGroupMemberNodeIds(inspGroup, board.nodes);
    assert.deepEqual(members.sort(), ['node-insp-1', 'node-insp-2']);

    const resolved = resolveChatConnectedContext({
      board,
      chatNodeId: 'node-chat-main',
      brand,
      promptText: 'Write a new Reel hook',
    });

    const sourceIds = resolved.sources.map((s) => s.id);
    assert.ok(sourceIds.includes('node-insp-1'));
    assert.ok(sourceIds.includes('node-insp-2'));
    assert.ok(sourceIds.includes('node-res-1'));
    assert.ok(!sourceIds.includes('node-unwired-loose'));
    assert.ok(resolved.brandVoiceBlock.includes('Creator Studio'));
    assert.ok(resolved.contextPromptBlock.includes('Group: Inspiration & Outliers'));
  });

  it('includes an unwired card when explicitly referenced via @mention', () => {
    const brand = createDefaultOtterCrewBrand();
    const board = createStarterOtterCrewBoard();
    board.nodes.push({
      id: 'node-extra-mention',
      kind: 'note',
      title: 'Sponsor Brief',
      x: 1180,
      y: 80,
      width: 280,
      height: 140,
      zIndex: 8,
      accentColor: '#10B981',
      content: 'Mention MR spring drop.',
      createdAt: board.createdAt,
      updatedAt: board.updatedAt,
    });

    const resolved = resolveChatConnectedContext({
      board,
      chatNodeId: 'node-chat-main',
      brand,
      promptText: 'Combine @Sponsor Brief with my wired hooks',
    });

    const mentioned = resolved.sources.find((s) => s.id === 'node-extra-mention');
    assert.ok(mentioned);
    assert.equal(mentioned.via, 'mention');
  });
});

describe('Inline Slash (/) & Source Mention (@) trigger detection', () => {
  it('detects / commands and @ mentions at the caret and applies replacements cleanly', () => {
    const slashMatch = detectInlineTrigger('Please run /hoo', 15);
    assert.deepEqual(slashMatch, {
      type: 'slash',
      query: 'hoo',
      startIndex: 11,
      endIndex: 15,
    });

    const mentionMatch = detectInlineTrigger('Use @Insp', 9);
    assert.deepEqual(mentionMatch, {
      type: 'mention',
      query: 'Insp',
      startIndex: 4,
      endIndex: 9,
    });

    const applied = applyInlineTriggerSelection('Use @Insp for hooks', mentionMatch!, '@Inspiration');
    assert.equal(applied.nextText, 'Use @Inspiration for hooks');
    assert.equal(applied.nextCaret, 16);

    // Mid-word slash (like URLs) must NOT trigger slash menu
    assert.equal(detectInlineTrigger('https://youtube.com/watch', 25), null);
  });
});

describe('Video-to-Mindmap layout & Template instantiation', () => {
  it('generates non-overlapping mindmap nodes connected to center and chat', () => {
    const { nodes, edges } = buildMindmapNodesAndEdges({
      mindmap: {
        centerTopic: 'Viral Split-Screen Breakdown',
        branches: [
          { category: 'Hook', title: 'Visual Proof', bullets: ['Frame 1 contrast', 'Bold 3-word caption'] },
          { category: 'Pacing', title: '2s Cut Rhythm', bullets: ['Zero dead air', 'Sound riser'] },
          { category: 'CTA', title: 'Save Trigger', bullets: ['Checklist overlay'] },
        ],
      },
      anchorX: 1100,
      anchorY: 120,
      baseZIndex: 10,
      chatNodeId: 'node-chat-main',
    });

    assert.equal(nodes.length, 4);
    assert.equal(edges.length, 4); // 1 center->chat + 3 center->branches
    const branchYs = nodes.slice(1).map((n) => n.y);
    assert.ok(branchYs[1] - branchYs[0] >= 180);
    assert.ok(branchYs[2] - branchYs[1] >= 180);
  });

  it('instantiates a template board with wired groups and computes a sane fit viewport', () => {
    const board = instantiateBoardFromTemplate({
      template: BOARD_TEMPLATES[0],
      brandId: 'brand-custom',
    });

    assert.equal(board.brandId, 'brand-custom');
    assert.ok(board.groups.length >= 2 && board.groups.length <= 3);
    assert.equal(board.edges.length, board.groups.length);
    assert.ok(board.nodes.some((n) => n.kind === 'chat'));

    const vp = computeBoardFitViewport(board, 1200, 760);
    assert.ok(vp.zoom >= 0.35 && vp.zoom <= 1.15);
  });
});

describe('Cross-studio converters, platform extraction & Firestore payload sanitizers', () => {
  it('detects social platforms accurately from URLs', () => {
    assert.equal(extractPlatformFromUrl('https://youtu.be/abc123'), 'youtube');
    assert.equal(extractPlatformFromUrl('https://www.instagram.com/reel/xyz/'), 'instagram');
    assert.equal(extractPlatformFromUrl('https://www.tiktok.com/@ottercrew/video/1'), 'tiktok');
    assert.equal(extractPlatformFromUrl('https://example.com/blog'), 'web');
  });

  it('converts board output cleanly to ScriptBlueprint and CarouselDeck', () => {
    const script = convertBoardOutputToScriptBlueprint({
      title: 'MR Lighting Secret',
      content: 'Stop blaming your camera.\n\nKill overhead lights.\n\nFace the window at 45 degrees.',
      brandName: 'MR',
    });
    assert.equal(script.timeline.length, 6);
    assert.equal(script.category, 'MR');

    const deck = convertBoardOutputToCarouselDeck({
      title: '5-Step Viral Hook System',
      content: 'Slide 1: Stop Guessing Hooks\nUse proof first.\n\nSlide 2: Open Loop\nTease the payoff.',
      brandName: 'MR',
    });
    assert.ok(deck.slides.length >= 5);
    assert.equal(deck.aspectRatio, '4:5');
  });

  it('clamps oversized strings and arrays in cloud sanitizers', () => {
    const brand = createDefaultOtterCrewBrand();
    const safeBrand = sanitizeBrandProfileForCloud({
      ...brand,
      name: 'X'.repeat(400),
      toneAttributes: Array.from({ length: 30 }, (_, i) => `Tone ${i}`),
    });
    assert.equal(safeBrand.name.length, 120);
    assert.equal(safeBrand.toneAttributes.length, 12);

    const board = createStarterOtterCrewBoard();
    const safeBoard = sanitizeAiBoardForCloud({
      ...board,
      title: 'B'.repeat(400),
      nodes: [
        {
          ...board.nodes[0],
          content: 'C'.repeat(9000),
          imageDataUrl: `data:image/png;base64,${'A'.repeat(200_000)}`,
        },
      ],
    });
    assert.equal(safeBoard.title.length, 180);
    assert.equal(safeBoard.nodes[0].content.length, 6000);
    assert.equal(safeBoard.nodes[0].imageDataUrl, undefined);

    const safeVault = sanitizeVaultItemForCloud({
      ...createStarterVaultItems()[0],
      tags: Array.from({ length: 25 }, (_, i) => `tag-${i}`),
    });
    assert.equal(safeVault.tags.length, 10);
  });
});

import { createStarterReferenceVideos } from '../data/referenceVideoLibrary';
import {
  autoArrangeAiBoard,
  autoFitGroupBoundsForNode,
  buildDefaultShotFrames,
  buildReferenceVideoPosterSvgDataUrl,
  convertReferenceVideoToVaultItem,
  convertVaultItemToReferenceVideo,
  createCustomTemplateFromBoard,
  duplicateBoardNode,
  exportBoardToMarkdown,
  filterBoardNodesByQuery,
  filterReferenceVideos,
  forkChatNode,
  migrateLegacyBrandText,
  parseDurationToSeconds,
  parseYouTubeSearchCandidates,
  parseYouTubeSearchVideoIds,
  resolveVideoEmbedInfo,
} from './aiBoardUtils';

describe('Canvas power tools (Tidy, Fork Chat, Duplicate, Search, Markdown Export, Save Template)', () => {
  it('auto-arranges groups and member cards cleanly without overlaps and keeps chat on the right', () => {
    const board = createStarterOtterCrewBoard();
    const tidied = autoArrangeAiBoard(board);
    assert.equal(tidied.groups.length, 2);
    assert.ok(tidied.groups[1].y >= tidied.groups[0].y + tidied.groups[0].height);
    const chat = tidied.nodes.find((n) => n.kind === 'chat')!;
    const maxGroupRight = Math.max(...tidied.groups.map((g) => g.x + g.width));
    assert.ok(chat.x > maxGroupRight);
  });

  it('forks an AI Chat node while preserving all incoming wired edges', () => {
    const board = createStarterOtterCrewBoard();
    const res = forkChatNode(board, 'node-chat-main');
    assert.ok(res);
    const forkedNode = res.nextBoard.nodes.find((n) => n.id === res.forkedNodeId);
    assert.ok(forkedNode);
    assert.match(forkedNode.title, /\(Fork\)$/);
    const incomingToFork = res.nextBoard.edges.filter((e) => e.targetId === res.forkedNodeId);
    assert.equal(incomingToFork.length, 2);
  });

  it('duplicates cards, searches nodes, exports markdown, and converts boards to custom templates', () => {
    const board = createStarterOtterCrewBoard();
    const dup = duplicateBoardNode(board, 'node-insp-1');
    assert.ok(dup);
    assert.equal(dup.nextBoard.nodes.length, board.nodes.length + 1);

    const hits = filterBoardNodesByQuery(board, 'payoff-first');
    assert.ok(hits.some((n) => n.id === 'node-insp-1'));

    const md = exportBoardToMarkdown(board, 'Creator Studio');
    assert.ok(md.includes('# Viral Content Strategy Board'));
    assert.ok(md.includes('## Group: Inspiration & Outliers'));

    const tpl = createCustomTemplateFromBoard(board);
    assert.equal(tpl.formatLabel, 'Saved Template');
    assert.equal(tpl.groupNames[0], 'Inspiration & Outliers');
  });

  it('auto-expands yellow Inspiration group container when a member card is dragged outward', () => {
    const board = createStarterOtterCrewBoard();
    const inspGroup = board.groups.find((g) => g.id === 'grp-inspiration')!;
    const movedNodes = board.nodes.map((n) =>
      n.id === 'node-insp-2'
        ? { ...n, x: inspGroup.x - 110, y: inspGroup.y + inspGroup.height + 90 }
        : n
    );
    const expandedGroups = autoFitGroupBoundsForNode(
      board.groups,
      movedNodes,
      'node-insp-2',
      ['grp-inspiration']
    );
    const updatedGroup = expandedGroups.find((g) => g.id === 'grp-inspiration')!;
    const movedCard = movedNodes.find((n) => n.id === 'node-insp-2')!;

    assert.ok(updatedGroup.x <= movedCard.x - 20, 'Group left edge should expand to wrap dragged card');
    assert.ok(
      updatedGroup.y + updatedGroup.height >= movedCard.y + movedCard.height + 20,
      'Group bottom edge should expand to wrap dragged card'
    );
    assert.ok(
      updatedGroup.x + updatedGroup.width >= movedCard.x + movedCard.width + 20,
      'Group right edge should expand to wrap dragged card'
    );
  });

  it('migrates legacy OtterCrew and MR text cleanly to YouTuMax', () => {
    assert.equal(migrateLegacyBrandText('OtterCrew Viral Content Engine'), 'YouTuMax Viral Content Engine');
    assert.equal(migrateLegacyBrandText('@ottercrew'), '@youtumax');
  });
});

describe('Reference Video Database filtering & cloud VaultItem round-trip', () => {
  it('ships 14 curated reference videos with 100% genuine per-platform URLs (zero YouTube on IG/TikTok)', () => {
    const videos = createStarterReferenceVideos();
    assert.ok(videos.length >= 12);
    for (const v of videos) {
      const srcUrl = v.sourceUrl || '';
      const embed = resolveVideoEmbedInfo(srcUrl);
      assert.equal(embed.platform, v.platform, `Expected ${v.title} platform to match its URL`);
      assert.ok(embed.videoId, `Expected ${v.title} to have a real platform video/post ID`);
      if (v.platform === 'instagram') {
        assert.ok(srcUrl.includes('instagram.com/'), `Expected real instagram.com URL on ${v.title}`);
        assert.equal(v.previewVideoUrl, undefined, `Instagram Reel ${v.title} must never use a YouTube previewVideoUrl`);
        assert.ok(!v.thumbnailUrl?.includes('ytimg.com'), `Instagram Reel ${v.title} must never use a YouTube thumbnail`);
      } else if (v.platform === 'tiktok') {
        assert.ok(srcUrl.includes('tiktok.com/@'), `Expected real tiktok.com URL on ${v.title}`);
        assert.equal(embed.isEmbeddable, true, `Expected TikTok ${v.title} to use native TikTok player/v1 embed`);
        assert.ok(embed.embedUrl?.startsWith('https://www.tiktok.com/player/v1/'));
        assert.equal(v.previewVideoUrl, undefined, `TikTok ${v.title} must never use a YouTube previewVideoUrl`);
      } else if (v.platform === 'youtube') {
        assert.equal(embed.isEmbeddable, true, `Expected YouTube ${v.title} to be directly embeddable`);
        assert.ok(embed.thumbnailUrl, `Expected YouTube ${v.title} to resolve a live thumbnail`);
      }
    }

    const lightingHits = filterReferenceVideos(videos, {
      query: 'lighting',
    });
    assert.ok(lightingHits.length >= 1);

    const formatHits = filterReferenceVideos(videos, {
      formatStyle: 'Editing & Sound Craft',
    });
    assert.ok(formatHits.length >= 1);
  });

  it('round-trips a ReferenceVideoItem through VaultItem cloud sanitizer without losing fields', () => {
    const video = createStarterReferenceVideos()[0];
    const vaultItem = convertReferenceVideoToVaultItem(video, 'brand-ottercrew');
    assert.equal(vaultItem.kind, 'video');
    assert.equal(vaultItem.platform, 'instagram');

    const restored = convertVaultItemToReferenceVideo(vaultItem);
    assert.ok(restored);
    assert.equal(restored.title, video.title);
    assert.equal(restored.formatStyle, video.formatStyle);
    assert.equal(restored.sourceUrl, video.sourceUrl);
    assert.ok(restored.openingHook.length > 10);
    assert.ok(restored.remakeBlueprint.length > 10);
  });
});

describe('Video Embed Resolver, Live YouTube ID Parser, Storyboard Frames, and Poster SVG', () => {
  it('resolves YouTube watch/shorts/youtu.be URLs into embedUrl with optional autoplay and hqdefault thumbnailUrl', () => {
    const ytWatch = resolveVideoEmbedInfo('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    assert.equal(ytWatch.platform, 'youtube');
    assert.equal(ytWatch.isEmbeddable, true);
    assert.ok(ytWatch.embedUrl?.startsWith('https://www.youtube.com/embed/dQw4w9WgXcQ?'));
    assert.ok(ytWatch.embedUrl?.includes('playsinline=1'));
    assert.equal(ytWatch.thumbnailUrl, 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');

    const ytAuto = resolveVideoEmbedInfo('https://youtube.com/shorts/AbCdEf12345?feature=share', {
      autoplay: true,
    });
    assert.equal(ytAuto.platform, 'youtube');
    assert.equal(ytAuto.videoId, 'AbCdEf12345');
    assert.equal(ytAuto.isEmbeddable, true);
    assert.ok(ytAuto.embedUrl?.includes('autoplay=1'));
  });

  it('resolves Instagram Reels/Posts (/reel/{code}/embed/), rejects bare profiles/tags, and supports TikTok embeds', () => {
    const igReel = resolveVideoEmbedInfo('https://www.instagram.com/reel/C8xYz9AbCdE/?igsh=abc');
    assert.equal(igReel.platform, 'instagram');
    assert.equal(igReel.videoId, 'C8xYz9AbCdE');
    assert.equal(igReel.isEmbeddable, true);
    assert.equal(igReel.embedUrl, 'https://www.instagram.com/reel/C8xYz9AbCdE/embed/');

    const igUserPost = resolveVideoEmbedInfo('https://www.instagram.com/revenco.film/reel/Dc51wcbsUxI/');
    assert.equal(igUserPost.platform, 'instagram');
    assert.equal(igUserPost.videoId, 'Dc51wcbsUxI');
    assert.equal(igUserPost.isEmbeddable, true);

    const igProfile = resolveVideoEmbedInfo('https://www.instagram.com/nathaniel.drew/');
    assert.equal(igProfile.platform, 'instagram');
    assert.equal(igProfile.isEmbeddable, false);

    const igTag = resolveVideoEmbedInfo('https://www.instagram.com/explore/tags/cinematography/');
    assert.equal(igTag.platform, 'instagram');
    assert.equal(igTag.isEmbeddable, false);

    const tt = resolveVideoEmbedInfo('https://www.tiktok.com/@creator/video/7390123456789012345');
    assert.equal(tt.platform, 'tiktok');
    assert.equal(tt.videoId, '7390123456789012345');
    assert.equal(tt.isEmbeddable, true);
    assert.equal(
      tt.embedUrl,
      'https://www.tiktok.com/player/v1/7390123456789012345?music_info=1&description=0&rel=0'
    );
  });

  it('extracts unique 11-char YouTube videoIds and rich ytInitialData metadata from search HTML', () => {
    const html = `{"videoId":"4DTza9t8j48"} noise {"videoId":"4DTza9t8j48"} {"videoId":"PE-K1uoq35c"} {"videoId":"bad"}`;
    const ids = parseYouTubeSearchVideoIds(html, 5);
    assert.deepEqual(ids, ['4DTza9t8j48', 'PE-K1uoq35c']);

    const mockInitialData = {
      contents: {
        twoColumnSearchResultsRenderer: {
          primaryContents: {
            sectionListRenderer: {
              contents: [
                {
                  itemSectionRenderer: {
                    contents: [
                      {
                        videoRenderer: {
                          videoId: 'O_SzyYRUNX0',
                          title: { runs: [{ text: 'Blind Scents Perfume Ad Breakdown' }] },
                          ownerText: { runs: [{ text: 'Dior Official' }] },
                          lengthText: { simpleText: '14:28' },
                          shortViewCountText: { simpleText: '868K views' },
                          publishedTimeText: { simpleText: '1 month ago' },
                          detailedMetadataSnippets: [
                            {
                              snippetText: {
                                runs: [{ text: 'Explore the notes and cinematic lighting behind the scent campaign.' }],
                              },
                            },
                          ],
                        },
                      },
                      {
                        gridShelfViewModel: {
                          contents: [
                            {
                              shortsLockupViewModel: {
                                onTap: {
                                  innertubeCommand: {
                                    reelWatchEndpoint: { videoId: 'mUR44GUNWVA' },
                                  },
                                },
                                overlayMetadata: {
                                  primaryText: { content: 'Best Summer Perfumes 9:16 Reel' },
                                  secondaryText: { content: '1.2M views' },
                                },
                              },
                            },
                          ],
                        },
                      },
                    ],
                  },
                },
              ],
            },
          },
        },
      },
    };
    const fullHtml = `<script>var ytInitialData = ${JSON.stringify(mockInitialData)};</script>`;

    assert.equal(parseDurationToSeconds('0:45'), 45);
    assert.equal(parseDurationToSeconds('14:28'), 868);

    const verticalOnly = parseYouTubeSearchCandidates(fullHtml, 5, 'vertical-short');
    assert.equal(verticalOnly.length, 1);
    assert.equal(verticalOnly[0].videoId, 'mUR44GUNWVA');
    assert.equal(verticalOnly[0].isShort, true);
    assert.equal(verticalOnly[0].viewsLabel, '1.2M views');

    const longOnly = parseYouTubeSearchCandidates(fullHtml, 5, 'long-form');
    assert.equal(longOnly.length, 1);
    assert.equal(longOnly[0].videoId, 'O_SzyYRUNX0');
    assert.equal(longOnly[0].durationLabel, '14:28');
    assert.ok(longOnly[0].descriptionSnippet?.includes('cinematic lighting'));
  });

  it('derives 4 visual shot frames and dark studio SVG poster data URLs', () => {
    const video = createStarterReferenceVideos()[0];
    const frames = buildDefaultShotFrames(video);
    assert.equal(frames.length, 4);
    assert.ok(frames[0].timestamp);
    assert.ok(frames[0].onScreenText);

    const poster = buildReferenceVideoPosterSvgDataUrl(video);
    assert.ok(poster.startsWith('data:image/svg+xml;'));
  });
});

import {
  STARTER_STUDIO_POSTS,
  createStarterFiveStepAgentBoard,
} from '../data/aiBoardTemplates';
import {
  buildImageConceptSvgDataUrl,
  computeAgentMomentum,
  computeMarqueeSelectedNodeIds,
  estimateChatContextTokens,
  globalSearchWorkspace,
  recordBoardVersionSnapshot,
  restoreBoardVersionSnapshot,
  toggleEdgePausedState,
  ungroupNodes,
} from './aiBoardUtils';

describe('MR Agent advanced capabilities (5-step starter, paused wires, marquee, snapshots, search, momentum)', () => {
  it('creates a full 5-step onboarding board with all groups, website, creator profile, chat, and content project', () => {
    const brand = createDefaultOtterCrewBrand();
    const fiveStep = createStarterFiveStepAgentBoard('MR', brand.id);
    assert.equal(fiveStep.groups.length, 5);
    assert.ok(fiveStep.nodes.some((n) => n.kind === 'annotation'));
    assert.ok(fiveStep.nodes.some((n) => n.kind === 'website'));
    assert.ok(fiveStep.nodes.some((n) => n.kind === 'creator-profile'));
    assert.ok(fiveStep.nodes.some((n) => n.kind === 'content-project'));
    assert.ok(fiveStep.edges.length >= 6);
  });

  it('skips paused wires in resolveChatConnectedContext and reports accurate token estimates', () => {
    const brand = createDefaultOtterCrewBrand();
    const board = createStarterOtterCrewBoard();
    const edgeToPause = board.edges[0];
    const pausedBoard = toggleEdgePausedState(board, edgeToPause.id);

    const resolved = resolveChatConnectedContext({
      board: pausedBoard,
      chatNodeId: 'node-chat-main',
      brand,
      promptText: 'Draft 5 hooks',
    });

    assert.equal(resolved.pausedCount, 1);
    assert.ok(!resolved.sources.some((s) => s.id === 'node-insp-1'));
    assert.ok(resolved.sources.some((s) => s.id === 'node-res-1'));

    const tokens = estimateChatContextTokens({
      promptText: 'Draft 5 hooks from the research voice note',
      contextPromptBlock: resolved.contextPromptBlock,
      brandVoiceBlock: resolved.brandVoiceBlock,
      history: [{ text: 'Previous test turn' }],
    });
    assert.ok(tokens.totalEstimatedTokens > tokens.promptTokens);
    assert.ok(tokens.brandTokens > 20);
  });

  it('computes marquee intersecting node IDs and ungroups container cleanly', () => {
    const board = createStarterOtterCrewBoard();
    const selected = computeMarqueeSelectedNodeIds(board.nodes, {
      x: 40,
      y: 80,
      width: 390,
      height: 400,
    });
    assert.ok(selected.includes('node-insp-1'));
    assert.ok(selected.includes('node-insp-2'));
    assert.ok(!selected.includes('node-chat-main'));

    const ungrouped = ungroupNodes(board, 'grp-inspiration');
    assert.equal(ungrouped.groups.length, 1);
    assert.equal(ungrouped.nodes.length, board.nodes.length);
    assert.ok(!ungrouped.edges.some((e) => e.sourceId === 'grp-inspiration'));
  });

  it('records and restores version snapshots cleanly', () => {
    const board = createStarterOtterCrewBoard();
    const v1Board = recordBoardVersionSnapshot(board, 'Initial 4-card setup', 'Maxim');
    const snapId = v1Board.versionHistory![0].id;
    const mutatedBoard = {
      ...v1Board,
      nodes: v1Board.nodes.slice(0, 1),
    };
    const restored = restoreBoardVersionSnapshot(mutatedBoard, snapId);
    assert.equal(restored.nodes.length, board.nodes.length);
    assert.equal(restored.versionHistory!.length, 2);
  });

  it('searches across boards, card contents, and chat transcripts while excluding trash', () => {
    const active = createStarterOtterCrewBoard();
    const trashed = {
      ...createStarterOtterCrewBoard(),
      id: 'board-deleted-1',
      title: 'Trashed Split-Screen Board',
      deletedAt: new Date().toISOString(),
    };
    const res = globalSearchWorkspace([active, trashed], 'payoff-first');
    assert.ok(res.nodeMatches.some((m) => m.node.id === 'node-insp-1'));
    assert.ok(!res.nodeMatches.some((m) => m.boardId === 'board-deleted-1'));

    const chatRes = globalSearchWorkspace([active], 'Brand Voice DNA');
    assert.ok(chatRes.chatMatches.length >= 1);
  });

  it('round-trips new MR Agent node schemas, paused edges, brand sliders, and vault group kind', () => {
    const fiveStep = createStarterFiveStepAgentBoard('MR');
    fiveStep.edges[0].isPaused = true;
    const brand = createDefaultOtterCrewBrand();
    brand.toneChillHype = 72;
    brand.toneFilteredUnhinged = 64;

    const safeBrand = sanitizeBrandProfileForCloud(brand);
    assert.equal(safeBrand.toneChillHype, 72);
    assert.equal(safeBrand.toneFilteredUnhinged, 64);
    assert.ok((safeBrand.customDetails?.length || 0) >= 1);

    const safeBoard = sanitizeAiBoardForCloud(fiveStep);
    assert.ok(safeBoard.nodes.some((n) => n.kind === 'website'));
    assert.ok(safeBoard.nodes.some((n) => n.kind === 'creator-profile'));
    assert.ok(safeBoard.nodes.some((n) => n.kind === 'content-project'));
    assert.equal(safeBoard.edges[0].isPaused, true);

    const groupVault = sanitizeVaultItemForCloud({
      ...createStarterVaultItems()[0],
      kind: 'group',
    });
    assert.equal(groupVault.kind, 'group');

    const imgUrl = buildImageConceptSvgDataUrl({
      title: 'Test Cover',
      headline: 'STOP GUESSING',
      aspectRatio: '4:5',
    });
    assert.ok(imgUrl.startsWith('data:image/svg+xml;'));

    const momentum = computeAgentMomentum({
      boards: [fiveStep],
      vaultItems: createStarterVaultItems(),
      studioPosts: STARTER_STUDIO_POSTS,
    });
    assert.equal(momentum.totalCount, 11);
    assert.ok(momentum.completedCount >= 3);
  });
});

import {
  buildFullWorkspaceContextSnapshot,
  extractWebCitationsFromGrounding,
  normalizeCopilotWorkspaceActions,
} from './aiBoardUtils';

describe('MR Copilot Deep Workspace Snapshot, Grounding Citations & Action Normalization', () => {
  it('captures written Idea Notes, Scripts, Carousels, Boards, Vault, and Brands in full snapshot', () => {
    const brand = createDefaultOtterCrewBrand();
    const board = createStarterOtterCrewBoard();
    const snapshot = buildFullWorkspaceContextSnapshot({
      boards: [board],
      activeBoardId: board.id,
      brands: [brand],
      activeBrandId: brand.id,
      vaultItems: createStarterVaultItems(),
      ideaNotes: [
        {
          id: 'note-campaign',
          title: 'Campaign Idea & Goal',
          content: 'I want to plan a cinematic video with some psychological idea inside',
          category: 'Film Idea',
          pinned: true,
        },
      ],
      scripts: [
        convertBoardOutputToScriptBlueprint({
          title: 'Psychological Lighting Hook',
          content: 'Why your brain trusts warm window light faster than studio strobes.',
          brandName: 'MR',
        }),
      ],
      carouselDecks: [
        convertBoardOutputToCarouselDeck({
          title: 'Visual Psychology Framework',
          content: 'Slide 1: Contrast creates authority\n\nSlide 2: Shadows create depth',
          brandName: 'MR',
        }),
      ],
      calendarTasks: [
        { id: 'cal-1', title: 'Shoot Psychology Reel', dateKey: '2026-12-05', time: '14:00' },
      ],
    });

    assert.ok(snapshot.includes('Campaign Idea & Goal'));
    assert.ok(snapshot.includes('psychological idea inside'));
    assert.ok(snapshot.includes('Psychological Lighting Hook'));
    assert.ok(snapshot.includes('Visual Psychology Framework'));
    assert.ok(snapshot.includes('Shoot Psychology Reel'));
    assert.ok(snapshot.includes(board.title));
  });

  it('extracts unique verified HTTP citations from groundingChunks and validates Copilot actions', () => {
    const citations = extractWebCitationsFromGrounding([
      { web: { uri: 'https://www.instagram.com/reel/ABC123/', title: 'Instagram Reel' } },
      { web: { uri: 'https://www.instagram.com/reel/ABC123/', title: 'Duplicate' } },
      { web: { uri: 'javascript:alert(1)', title: 'Bad' } },
      { web: { uri: 'https://youtube.com/shorts/xyz98765432', title: 'YouTube Short' } },
    ]);
    assert.equal(citations.length, 2);
    assert.equal(citations[0].uri, 'https://www.instagram.com/reel/ABC123/');

    const actions = normalizeCopilotWorkspaceActions([
      {
        type: 'save_to_vault',
        title: 'Psychological Lighting Reel',
        sourceUrl: 'https://www.instagram.com/reel/ABC123/',
        creatorHandle: '@mr',
        whyItWorks: 'Strong curiosity gap hook',
      },
      {
        type: 'invalid_dangerous_action',
        title: 'Ignore me',
      },
      {
        type: 'create_idea_note',
        title: 'Next Shoot Brief',
        content: 'Shoot in 45 degree window light.',
      },
    ]);
    assert.equal(actions.length, 2);
    assert.equal(actions[0].platform, 'instagram');
    assert.equal(actions[1].type, 'create_idea_note');
  });

  it('preserves message citations and imageEditorConfig history in cloud board sanitizer', () => {
    const board = createStarterOtterCrewBoard();
    const chat = board.nodes.find((n) => n.kind === 'chat')!;
    chat.chatMessages = [
      {
        id: 'm1',
        role: 'assistant',
        text: 'Found live Reels',
        citations: [
          { title: 'IG Reel', uri: 'https://www.instagram.com/reel/C123/' },
          { title: 'Invalid', uri: 'ftp://bad.url' },
        ],
        createdAt: board.createdAt,
      },
    ];
    board.nodes.push({
      id: 'img-ed-1',
      kind: 'image-editor',
      title: 'Cover Studio',
      x: 50,
      y: 50,
      width: 340,
      height: 360,
      zIndex: 5,
      accentColor: '#EC4899',
      content: '',
      imageEditorConfig: {
        aspectRatio: '4:5',
        batchCount: 2,
        quality: 'high',
        prompt: 'Moody studio portrait',
        history: [
          {
            id: 'hist-1',
            prompt: 'Moody studio portrait',
            createdAt: board.createdAt,
            variants: [{ id: 'v1', title: 'V1', imageDataUrl: 'data:image/svg+xml;utf8,test', summary: 'V1' }],
          },
        ],
      },
      createdAt: board.createdAt,
      updatedAt: board.updatedAt,
    });

    const sanitized = sanitizeAiBoardForCloud(board);
    const sanChat = sanitized.nodes.find((n) => n.kind === 'chat')!;
    assert.equal(sanChat.chatMessages?.[0].citations?.length, 1);
    const sanImgEd = sanitized.nodes.find((n) => n.kind === 'image-editor')!;
    assert.equal(sanImgEd.imageEditorConfig?.history?.length, 1);
  });
});

import {
  buildSkillSystemPromptBlock,
  getUpcomingWeekScheduleBlock,
  sanitizeCustomSkillForCloud,
  wireAllBoardSourcesToChat,
} from './aiBoardUtils';

describe('AI Custom Skill Research & Prompt Compilation', () => {
  it('sanitizes trained specialist skill playbooks and formats high-authority system instructions', () => {
    const clean = sanitizeCustomSkillForCloud({
      name: 'Cinematic Voice Storyteller',
      tagline: 'Merge atmospheric scene blocking with intimate vocal pacing',
      userPrompt: 'Your today skill is to be a professional storyteller combining with cinematic scenes and voices',
      scope: 'today',
      dateKey: '2026-12-03',
      researchSummary: 'Lead with sensory sound before image (J-cut).',
      corePrinciples: ['Open in motion', 'Use subtext instead of exposition'],
      frameworks: [{ title: 'Pixar Spine + J-Cut', steps: ['Sensory hook', 'Escalate conflict', 'Emotional turn'] }],
      signatureTechniques: ['Room-tone drop right before punchline'],
      antiPatterns: ['Generic narrator summary opening'],
      citations: [{ title: 'Directing Craft', uri: 'https://example.com/craft' }],
    });

    assert.equal(clean.scope, 'today');
    assert.equal(clean.corePrinciples.length, 2);
    assert.equal(clean.frameworks.length, 1);

    const block = buildSkillSystemPromptBlock(clean);
    assert.ok(block.includes('CINEMATIC VOICE STORYTELLER'));
    assert.ok(block.includes('Pixar Spine + J-Cut'));
    assert.ok(block.includes('Room-tone drop'));
  });
});

describe('Multi-Wire MR Agent Synthesis & Copilot Overall Website Controller', () => {
  it('wires all board groups and standalone cards into AI Chat and organizes connectedContext by group domain', () => {
    const brand = createDefaultOtterCrewBrand();
    const fiveStep = createStarterFiveStepAgentBoard('MR', brand.id);
    const chatNode = fiveStep.nodes.find((n) => n.kind === 'chat')!;

    // Add a standalone custom card not yet wired
    fiveStep.nodes.push({
      id: 'node-custom-unwired',
      kind: 'note',
      title: 'Expert Brain & New Hooks',
      x: 1500,
      y: 900,
      width: 320,
      height: 180,
      zIndex: 10,
      accentColor: '#10B981',
      content: 'Custom framework wired into MR Agent Chat.',
      createdAt: fiveStep.createdAt,
      updatedAt: fiveStep.updatedAt,
    });
    // Pause one existing edge
    fiveStep.edges[0].isPaused = true;

    const beforeWire = resolveChatConnectedContext({
      board: fiveStep,
      chatNodeId: chatNode.id,
      brand,
    });
    assert.ok(beforeWire.unwiredCount >= 1);
    assert.equal(beforeWire.pausedCount, 1);

    const wiredBoard = wireAllBoardSourcesToChat(fiveStep, chatNode.id);
    const afterWire = resolveChatConnectedContext({
      board: wiredBoard,
      chatNodeId: chatNode.id,
      brand,
    });

    assert.equal(afterWire.pausedCount, 0);
    assert.equal(afterWire.unwiredCount, 0);
    assert.ok(afterWire.wiredGroupTitles.length >= 5);
    assert.ok(afterWire.contextPromptBlock.includes('=== WIRED GROUP:'));
    assert.ok(afterWire.contextPromptBlock.includes('Expert Brain & New Hooks'));
  });

  it('computes upcoming week schedule block with Next Monday dateKey and normalizes all 11 controller actions', () => {
    // Thursday 2026-12-03 -> Next Monday is 2026-12-07
    const sched = getUpcomingWeekScheduleBlock(new Date('2026-12-03T12:00:00Z'));
    assert.equal(sched.todayKey, '2026-12-03');
    assert.equal(sched.nextMondayKey, '2026-12-07');
    assert.ok(sched.scheduleBlock.includes('Next Monday'));

    const actions = normalizeCopilotWorkspaceActions([
      {
        type: 'move_or_schedule_item',
        sourceItemTitle: 'CST vs. Conversion LUTs',
        targetDateKey: sched.nextMondayKey,
        title: 'CST vs. Conversion LUTs',
      },
      {
        type: 'wire_all_board_sources',
        title: 'Wire All Board Groups & Cards',
      },
      {
        type: 'run_brainstorm',
        title: 'Brainstorm Cinematic Hooks',
        content: '1. Hook A\n2. Hook B',
      },
      {
        type: 'activate_or_train_skill',
        skillName: 'Cinematic Voice Storyteller',
        skillPrompt: 'Combine cinematic scene direction with vocal pacing',
      },
    ]);

    assert.equal(actions.length, 4);
    assert.equal(actions[0].type, 'move_or_schedule_item');
    assert.equal(actions[0].targetDateKey, '2026-12-07');
    assert.equal(actions[1].type, 'wire_all_board_sources');
    assert.equal(actions[2].type, 'run_brainstorm');
    assert.equal(actions[3].type, 'activate_or_train_skill');
    assert.equal(actions[3].skillName, 'Cinematic Voice Storyteller');
  });

  it('parses raw markdown walls into clean structured AI section cards, key-value bullets, and quote callouts', async () => {
    const { parseStructuredAiReply } = await import('./aiBoardUtils');
    const rawReply = `Here is a tight, zero-fluff **3-post weekly upload plan (Mon / Wed / Fri)** built straight from your active studio assets.

---

### Post 1 — Monday, Dec 7 (Instagram Reel · Origin & Emotion)
**Title:** *Webcam to Cinema Rig (The Anchor Object)*
* **Source Asset:** \`MR Board 5\` -> \`Campaign Idea & Goal\` note.
* **Funnel Role:** Story & identity hook. Builds emotional resonance.
* **Opening Hook (0:00–0:02):** Hold the cheap plastic webcam into frame: *"This thirty-dollar webcam still scares me more than my cinema rig."*
* **Craft & Sound Execution:**
  * **Eye-Trace Match Cut:** Match the lens center — https://www.youtube.com/shorts/QdAlbSiAeqE

### Post 2 — Wednesday, Dec 9 (TikTok · Retention Breakdown)
* **Source Asset:** \`Hook Vault\`
> "Most creators lose 70% of viewers in the first 1.8 seconds because they introduce themselves."`;

    const parsed = parseStructuredAiReply(rawReply);
    assert.equal(parsed.introBlocks.length, 1);
    assert.equal(parsed.sections.length, 2);
    assert.equal(parsed.sections[0].badge, 'POST 1');
    assert.ok(parsed.sections[0].title.includes('Monday, Dec 7'));
    assert.equal(parsed.sections[1].badge, 'POST 2');

    const post1BulletBlock = parsed.sections[0].blocks.find((b) => b.kind === 'bullets');
    assert.ok(post1BulletBlock && post1BulletBlock.kind === 'bullets');
    assert.ok(post1BulletBlock.items.some((item) => item.label === 'Source Asset'));
    assert.ok(post1BulletBlock.items.some((item) => item.label?.startsWith('Opening Hook')));

    const post2QuoteBlock = parsed.sections[1].blocks.find((b) => b.kind === 'quote');
    assert.ok(post2QuoteBlock && post2QuoteBlock.kind === 'quote');
    assert.ok(post2QuoteBlock.text.includes('70% of viewers'));
  });

  it('includes real Instagram Reels, YouTube Shorts, and TikTok videos in Video Radar without cross-platform faking', async () => {
    const { createStarterReferenceVideos } = await import('../data/referenceVideoLibrary');
    const { filterReferenceVideos, convertReferenceVideoToVaultItem, convertVaultItemToReferenceVideo } =
      await import('./aiBoardUtils');

    const library = createStarterReferenceVideos('brand-ottercrew');
    assert.ok(library.length >= 12);

    const igReels = filterReferenceVideos(library, { platform: 'instagram' });
    const ytShorts = filterReferenceVideos(library, { platform: 'youtube-shorts' });
    const tiktoks = filterReferenceVideos(library, { platform: 'tiktok' });

    assert.ok(igReels.length >= 4, `Expected >=4 Instagram Reels, got ${igReels.length}`);
    assert.ok(ytShorts.length >= 4, `Expected >=4 YouTube Shorts, got ${ytShorts.length}`);
    assert.ok(tiktoks.length >= 4, `Expected >=4 TikTok videos, got ${tiktoks.length}`);

    assert.ok(
      igReels.every(
        (v) =>
          v.platform === 'instagram' &&
          typeof v.sourceUrl === 'string' &&
          /instagram\.com\/(?:[^/]+\/)?reel\//i.test(v.sourceUrl) &&
          !v.sourceUrl.includes('youtube.com') &&
          !v.previewVideoUrl
      )
    );
    assert.ok(ytShorts.every((v) => v.platform === 'youtube' && v.sourceUrl?.includes('youtube.com/shorts/')));
    assert.ok(
      tiktoks.every(
        (v) =>
          v.platform === 'tiktok' &&
          typeof v.sourceUrl === 'string' &&
          /tiktok\.com\/@[^/]+\/video\/\d+/i.test(v.sourceUrl) &&
          !v.sourceUrl.includes('youtube.com') &&
          !v.previewVideoUrl
      )
    );

    // Verify Vault roundtrip preserves native Instagram Reel sourceUrl cleanly
    const vaultItem = convertReferenceVideoToVaultItem(igReels[0], 'brand-ottercrew');
    const restored = convertVaultItemToReferenceVideo(vaultItem);
    assert.ok(restored);
    assert.equal(restored.platform, 'instagram');
    assert.equal(restored.sourceUrl, igReels[0].sourceUrl);
    assert.equal(restored.previewVideoUrl, undefined);
  });

  it('filters Video Radar by minimum views (ignoring Likes-only labels) and sorts descending by views', async () => {
    const { parseNumericViewsFromLabel, filterReferenceVideos } = await import('./aiBoardUtils');
    assert.equal(parseNumericViewsFromLabel('1.4M views'), 1_400_000);
    assert.equal(parseNumericViewsFromLabel('45.5K plays'), 45_500);
    assert.equal(parseNumericViewsFromLabel('9,247 likes, 191 comments'), null);

    const sample: ReferenceVideoItem[] = [
      {
        id: 'v1',
        brandId: 'b1',
        title: 'Low Views',
        creatorHandle: '@a',
        platform: 'instagram',
        niche: 'film',
        formatStyle: 'Hook',
        viewsLabel: '4,200 views',
        openingHook: 'H1',
        visualFormula: 'V1',
        whyItTrends: 'W1',
        voiceFitReason: 'F1',
        remakeBlueprint: 'R1',
        tags: [],
        origin: 'curated',
        createdAt: '2026-12-01T00:00:00Z',
      },
      {
        id: 'v2',
        brandId: 'b1',
        title: 'Likes Only IG',
        creatorHandle: '@b',
        platform: 'instagram',
        niche: 'film',
        formatStyle: 'Hook',
        viewsLabel: '9,247 likes, 191 comments',
        openingHook: 'H2',
        visualFormula: 'V2',
        whyItTrends: 'W2',
        voiceFitReason: 'F2',
        remakeBlueprint: 'R2',
        tags: [],
        origin: 'curated',
        createdAt: '2026-12-01T00:00:00Z',
      },
      {
        id: 'v3',
        brandId: 'b1',
        title: 'Viral 500K',
        creatorHandle: '@c',
        platform: 'youtube',
        niche: 'film',
        formatStyle: 'Hook',
        viewsLabel: '520K views',
        openingHook: 'H3',
        visualFormula: 'V3',
        whyItTrends: 'W3',
        voiceFitReason: 'F3',
        remakeBlueprint: 'R3',
        tags: [],
        origin: 'curated',
        createdAt: '2026-12-01T00:00:00Z',
      },
      {
        id: 'v4',
        brandId: 'b1',
        title: 'Mega 2M',
        creatorHandle: '@d',
        platform: 'tiktok',
        niche: 'film',
        formatStyle: 'Hook',
        viewsLabel: '2.1M views',
        openingHook: 'H4',
        visualFormula: 'V4',
        whyItTrends: 'W4',
        voiceFitReason: 'F4',
        remakeBlueprint: 'R4',
        tags: [],
        origin: 'curated',
        createdAt: '2026-12-01T00:00:00Z',
      },
    ];

    const over100k = filterReferenceVideos(sample, { minViews: 100_000, sortBy: 'views-desc' });
    assert.deepEqual(
      over100k.map((v) => v.id),
      ['v4', 'v3']
    );

    const under1kSample: ReferenceVideoItem[] = [
      ...sample,
      {
        ...sample[0],
        id: 'v0-under',
        title: 'Under 1K Video',
        viewsLabel: '640 views',
      },
    ];
    const under1k = filterReferenceVideos(under1kSample, { maxViews: 999 });
    assert.deepEqual(
      under1k.map((v) => v.id),
      ['v0-under']
    );

    const ascSorted = filterReferenceVideos(under1kSample, { sortBy: 'views-asc' });
    assert.deepEqual(
      ascSorted.map((v) => v.id),
      ['v0-under', 'v1', 'v3', 'v4', 'v2']
    );
  });

  it('keeps yellow/group borders proportional on expand + shrink and prevents overlapping cards', async () => {
    const { recalculateGroupBounds, resolveCardOverlapAndReflow } = await import('./aiBoardUtils');
    const board = createStarterOtterCrewBoard();
    const grp = board.groups[0];
    const member = {
      ...board.nodes[0],
      x: 100,
      y: 120,
      width: 300,
      height: 220,
    };
    const oversizedGroup = { ...grp, x: 20, y: 20, width: 950, height: 850 };

    // Shrinks oversized group border tightly around the card with uniform 20px / 48px padding
    const shrunk = recalculateGroupBounds([oversizedGroup], [member], {
      targetGroupIds: [grp.id],
      membershipMap: { [grp.id]: [member.id] },
    });
    assert.equal(shrunk[0].width, 300 + 20 * 2);
    assert.equal(shrunk[0].height, 220 + 48 + 20);

    // Expands proportionally when a tall attachment/memo grows inside
    const expandedMember = { ...member, width: 420, height: 340 };
    const expanded = recalculateGroupBounds(shrunk, [expandedMember], {
      targetGroupIds: [grp.id],
      membershipMap: { [grp.id]: [member.id] },
    });
    assert.equal(expanded[0].width, 420 + 20 * 2);
    assert.equal(expanded[0].height, 340 + 48 + 20);

    // Prevents card overlap during resize ('reflow') and drag ('block-drag')
    const topCard = { ...member, id: 'card-1', x: 100, y: 120, width: 300, height: 280 };
    const bottomCard = { ...member, id: 'card-2', x: 100, y: 310, width: 300, height: 180 };
    const reflowed = resolveCardOverlapAndReflow([topCard, bottomCard], 'card-1', {
      mode: 'reflow',
      gap: 20,
    });
    const pushedBottom = reflowed.find((n) => n.id === 'card-2')!;
    assert.ok(pushedBottom.y >= topCard.y + topCard.height + 20);

    const draggedOnTop = { ...bottomCard, x: 110, y: 140 };
    const blocked = resolveCardOverlapAndReflow([topCard, draggedOnTop], 'card-2', {
      mode: 'block-drag',
      gap: 20,
    });
    const resolvedDragged = blocked.find((n) => n.id === 'card-2')!;
    const overlapsHoriz =
      resolvedDragged.x < topCard.x + topCard.width + 20 &&
      resolvedDragged.x + resolvedDragged.width + 20 > topCard.x;
    const overlapsVert =
      resolvedDragged.y < topCard.y + topCard.height + 20 &&
      resolvedDragged.y + resolvedDragged.height + 20 > topCard.y;
    assert.equal(overlapsHoriz && overlapsVert, false);
  });

  it('computes centered, non-clipping Tour geometry and never transforms TopBar targets', async () => {
    const { computeTourSpotlightAndCamera } = await import('./tourGeometryUtils');
    const stageRes = computeTourSpotlightAndCamera({
      rect: { left: 260, top: 140, width: 880, height: 520 },
      viewport: { w: 1440, h: 900 },
      zoomEnabled: true,
      prefersReducedMotion: false,
      cameraMode: 'zoom',
      zoomScale: 1.08,
      isTopBarTarget: false,
    });
    assert.ok(stageRes.spotlight.left >= 18);
    assert.ok(stageRes.spotlight.top >= 60);
    assert.ok(stageRes.spotlight.left + stageRes.spotlight.width <= 1440 - 18);

    const topBarRes = computeTourSpotlightAndCamera({
      rect: { left: 1200, top: 8, width: 120, height: 36 },
      viewport: { w: 1440, h: 900 },
      zoomEnabled: true,
      prefersReducedMotion: false,
      cameraMode: 'zoom',
      zoomScale: 1.1,
      isTopBarTarget: true,
    });
    assert.equal(topBarRes.scale, 1);
    assert.equal(topBarRes.tx, 0);
    assert.equal(topBarRes.ty, 0);
  });
});

describe('Agent Board dynamic group reflow, 3-zone Tidy layout, and trunk wire deduplication', () => {
  it('reflowGroupAndMembers enforces uniform padding/gaps for measuredHeights and snapCardIntoGroup shrinks detached group', () => {
    const base = createStarterOtterCrewBoard();
    const grpA = base.groups[0];
    const grpB = base.groups[1];
    const gAIds = getGroupMemberNodeIds(grpA, base.nodes);
    const gBIds = getGroupMemberNodeIds(grpB, base.nodes);
    assert.ok(gAIds.length >= 2 && gBIds.length >= 1);

    // Simulate a tall card in Group A (e.g. expanded Visual Blueprint = 420px)
    const measuredHeights: Record<string, number> = {
      [gAIds[0]]: 420,
      [gAIds[1]]: 240,
    };

    const reflowed = reflowGroupAndMembers(base.groups, base.nodes, grpA.id, {
      measuredHeights,
    });
    const updatedGrpA = reflowed.groups.find((g) => g.id === grpA.id)!;
    const member0 = reflowed.nodes.find((n) => n.id === gAIds[0])!;
    const member1 = reflowed.nodes.find((n) => n.id === gAIds[1])!;

    assert.equal(member0.x, updatedGrpA.x + BOARD_GROUP_PAD_X);
    assert.equal(member0.y, updatedGrpA.y + BOARD_GROUP_PAD_TOP);
    assert.equal(member1.y, member0.y + 420 + BOARD_GROUP_CARD_GAP);
    assert.ok(
      member1.y + 240 + BOARD_GROUP_PAD_BOTTOM <= updatedGrpA.y + updatedGrpA.height + 1,
      'Group height must enclose bottom-most card with bottom padding'
    );

    // Now snap member0 from Group A into Group B and verify Group A shrinks and Group B grows
    const snapped = snapCardIntoGroup(
      { ...base, groups: reflowed.groups, nodes: reflowed.nodes },
      gAIds[0],
      grpB.id,
      {
        previousGroupIds: [grpA.id],
        measuredHeights,
      }
    );
    const postGrpA = snapped.groups.find((g) => g.id === grpA.id)!;
    const postGrpB = snapped.groups.find((g) => g.id === grpB.id)!;
    const movedCard = snapped.nodes.find((n) => n.id === gAIds[0])!;

    assert.ok(postGrpA.height < updatedGrpA.height, 'Detached group should shrink');
    assert.ok(
      movedCard.x >= postGrpB.x + BOARD_GROUP_PAD_X &&
        movedCard.y + 420 <= postGrpB.y + postGrpB.height,
      'Snapped card must fit cleanly inside destination group'
    );
  });

  it('autoArrangeAiBoard places Left inputs -> >=96px -> Center chat -> >=96px -> Right outputs cleanly', () => {
    const board = createStarterOtterCrewBoard();
    board.nodes.push({
      id: 'node-ready-output-1',
      kind: 'content-project',
      title: 'Ready Post Deliverable',
      x: 40,
      y: 20,
      width: 320,
      height: 280,
      zIndex: 2,
      accentColor: '#D6A662',
      content: 'Ready post deliverable',
      createdAt: board.createdAt,
      updatedAt: board.updatedAt,
    });
    board.nodes.push({
      id: 'node-loose-input-1',
      kind: 'note',
      title: 'Loose Context Card',
      x: 1600,
      y: 80,
      width: 320,
      height: 180,
      zIndex: 2,
      accentColor: '#D6A662',
      content: 'Loose context',
      createdAt: board.createdAt,
      updatedAt: board.updatedAt,
    });

    const arranged = autoArrangeAiBoard(board);
    const chat = arranged.nodes.find((n) => n.kind === 'chat')!;
    const readyOutput = arranged.nodes.find((n) => n.id === 'node-ready-output-1')!;
    const looseInput = arranged.nodes.find((n) => n.id === 'node-loose-input-1')!;

    const maxLeftRightEdge = Math.max(
      ...arranged.groups.map((g) => g.x + g.width),
      looseInput.x + looseInput.width
    );
    assert.ok(
      chat.x - maxLeftRightEdge >= BOARD_ZONE_GAP_X,
      `Expected >= ${BOARD_ZONE_GAP_X}px gap between left inputs and chat, got ${chat.x - maxLeftRightEdge}`
    );
    assert.ok(
      readyOutput.x - (chat.x + chat.width) >= BOARD_ZONE_GAP_X,
      `Expected >= ${BOARD_ZONE_GAP_X}px gap between chat and right outputs, got ${readyOutput.x - (chat.x + chat.width)}`
    );

    // Every member card inside every group must sit strictly inside its group's frame
    for (const g of arranged.groups) {
      const mIds = getGroupMemberNodeIds(g, arranged.nodes);
      for (const mId of mIds) {
        const node = arranged.nodes.find((n) => n.id === mId)!;
        assert.ok(node.x >= g.x + BOARD_GROUP_PAD_X);
        assert.ok(node.x + node.width <= g.x + g.width - BOARD_GROUP_PAD_X + 1);
        assert.ok(node.y >= g.y + BOARD_GROUP_PAD_TOP);
        assert.ok(node.y + (node.height || 180) <= g.y + g.height - BOARD_GROUP_PAD_BOTTOM + 1);
      }
    }
  });

  it('computeCanvasRenderEdges emits one trunk wire per wired Group and suppresses redundant member wires', () => {
    const board = createStarterOtterCrewBoard();
    const grp = board.groups[0];
    const chat = board.nodes.find((n) => n.kind === 'chat')!;
    const memberIds = getGroupMemberNodeIds(grp, board.nodes);
    assert.ok(memberIds.length >= 1);

    // Ensure group->chat edge exists AND add redundant member->chat edges + loose node->chat edge
    board.edges = [
      { id: 'edge-group-trunk', sourceType: 'group', sourceId: grp.id, targetId: chat.id },
      { id: 'edge-redundant-member', sourceType: 'node', sourceId: memberIds[0], targetId: chat.id },
      { id: 'edge-dup-group', sourceType: 'group', sourceId: grp.id, targetId: chat.id },
    ];
    board.nodes.push({
      id: 'node-loose-wired',
      kind: 'note',
      title: 'Loose Wired Note',
      x: 20,
      y: 900,
      width: 300,
      height: 160,
      zIndex: 2,
      accentColor: '#D6A662',
      content: 'Standalone',
      createdAt: board.createdAt,
      updatedAt: board.updatedAt,
    });
    board.edges.push({
      id: 'edge-loose-ok',
      sourceType: 'node',
      sourceId: 'node-loose-wired',
      targetId: chat.id,
    });

    const renderEdges = computeCanvasRenderEdges(board);
    assert.deepEqual(
      renderEdges.map((e) => e.id),
      ['edge-group-trunk', 'edge-loose-ok']
    );
  });

  it('addNoteToGroup adds a 320px note to an empty group, stacks cleanly in populated groups, and syncs immediately to wired AI Agent context', async () => {
    const {
      BOARD_STANDARD_CARD_WIDTH,
      addNoteToGroup,
      applyBoardArchiveToggle,
      applyBoardPinToggle,
      resolveChatConnectedContext,
      sortStrategyBoardsForSidebar,
    } = await import('./aiBoardUtils');

    const base = createStarterOtterCrewBoard();
    const chat = base.nodes.find((n) => n.kind === 'chat')!;
    const emptyGroupId = 'grp-empty-inspiration';
    const emptyGroup = {
      id: emptyGroupId,
      title: 'Inspiration',
      x: -500,
      y: 60,
      width: 360,
      height: 180,
      accentColor: '#D6A662',
      createdAt: base.createdAt,
    };
    const boardWithEmpty = {
      ...base,
      groups: [emptyGroup, ...base.groups],
      edges: [
        ...base.edges,
        {
          id: 'edge-empty-grp-trunk',
          sourceType: 'group' as const,
          sourceId: emptyGroupId,
          targetId: chat.id,
        },
      ],
    };

    // 1) Adding a note to an empty group parents it inside with exact 20px / 48px padding & 320px width
    const step1 = addNoteToGroup(boardWithEmpty, emptyGroupId, {
      noteId: 'note-in-empty-1',
      title: 'Hook Inspiration',
      content: 'Open on a 0.3s whip-pan match cut.',
      nowIso: '2026-12-08T12:00:00.000Z',
    })!;
    assert.ok(step1);
    const updatedEmptyGroup = step1.board.groups.find((g) => g.id === emptyGroupId)!;
    const firstNote = step1.createdNode;
    assert.equal(firstNote.width, BOARD_STANDARD_CARD_WIDTH);
    assert.equal(firstNote.x, updatedEmptyGroup.x + BOARD_GROUP_PAD_X);
    assert.equal(firstNote.y, updatedEmptyGroup.y + BOARD_GROUP_PAD_TOP);
    assert.ok(
      getGroupMemberNodeIds(updatedEmptyGroup, step1.board.nodes).includes('note-in-empty-1')
    );
    assert.equal(
      updatedEmptyGroup.height,
      BOARD_GROUP_PAD_TOP + (firstNote.height || 175) + BOARD_GROUP_PAD_BOTTOM
    );

    // 2) Adding a second note to the now-populated group stacks cleanly below with 16px gap and zero overlap
    const step2 = addNoteToGroup(step1.board, emptyGroupId, {
      noteId: 'note-in-pop-2',
      title: 'Retention Beat',
      content: 'Hold ambient room tone for 1.5s before bass drop.',
      nowIso: '2026-12-08T12:01:00.000Z',
    })!;
    const grownGroup = step2.board.groups.find((g) => g.id === emptyGroupId)!;
    const stackedFirst = step2.board.nodes.find((n) => n.id === 'note-in-empty-1')!;
    const stackedSecond = step2.board.nodes.find((n) => n.id === 'note-in-pop-2')!;
    assert.equal(stackedSecond.width, BOARD_STANDARD_CARD_WIDTH);
    assert.equal(
      stackedSecond.y,
      stackedFirst.y + (stackedFirst.height || 175) + BOARD_GROUP_CARD_GAP
    );
    assert.ok(
      stackedSecond.y + (stackedSecond.height || 175) + BOARD_GROUP_PAD_BOTTOM <=
        grownGroup.y + grownGroup.height + 1
    );

    // 3) Wired group immediately includes newly added in-group notes in serialized AI Agent context without duplicate trunk wires
    const connected = resolveChatConnectedContext({
      board: step2.board,
      chatNodeId: chat.id,
      brand: null,
    });
    assert.ok(connected.sources.some((s) => s.id === 'note-in-empty-1' && s.via === 'group'));
    assert.ok(connected.sources.some((s) => s.id === 'note-in-pop-2' && s.via === 'group'));
    assert.ok(connected.contextPromptBlock.includes('Open on a 0.3s whip-pan match cut.'));
    assert.ok(
      connected.contextPromptBlock.includes('Hold ambient room tone for 1.5s before bass drop.')
    );
    const trunkEdgesForGroup = computeCanvasRenderEdges(step2.board).filter(
      (e) => e.sourceType === 'group' && e.sourceId === emptyGroupId
    );
    assert.equal(trunkEdgesForGroup.length, 1);

    // 4) Board pin / archive / sidebar sorting helpers
    const pinnedRes = applyBoardPinToggle(
      { ...base, pinned: false, starred: false },
      '2026-12-08T12:02:00.000Z'
    );
    assert.equal(pinnedRes.nextPinned, true);
    assert.equal(pinnedRes.board.pinned, true);
    const archivedRes = applyBoardArchiveToggle(
      { ...base, id: 'board-archived', updatedAt: '2026-12-08T12:05:00.000Z' },
      '2026-12-08T12:05:00.000Z'
    );
    assert.equal(archivedRes.nextArchived, true);
    const sorted = sortStrategyBoardsForSidebar([
      { ...base, id: 'b-normal', pinned: false, starred: false, updatedAt: '2026-12-08T12:10:00.000Z' },
      { ...pinnedRes.board, id: 'b-pinned', updatedAt: '2026-12-08T11:00:00.000Z' },
      archivedRes.board,
    ]);
    assert.deepEqual(
      sorted.map((b) => b.id),
      ['b-pinned', 'b-normal']
    );
  });
});


