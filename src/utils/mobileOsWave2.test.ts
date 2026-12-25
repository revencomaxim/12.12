import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const readSource = (relPath: string) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

test('Wave 2 Part 1 — Script Studio V2 unified mobile workspace retires legacy fallback and exposes full desktop parity', () => {
  // Legacy fallback file must be retired
  assert.equal(
    fs.existsSync(path.join(ROOT, 'src/components/ScriptStudioAdaptiveEditor.tsx')),
    false,
    'ScriptStudioAdaptiveEditor.tsx should be deleted with zero remaining imports'
  );

  const studioView = readSource('src/components/ScriptStudioView.tsx');
  const studioCanvas = readSource('src/components/ScriptStudioDesktopCanvas.tsx');
  const studioInspector = readSource('src/components/ScriptStudioDesktopInspector.tsx');
  const ecosystemBus = readSource('src/utils/ecosystemBus.ts');

  // Zero references to legacy adaptive editor
  assert.equal(
    studioView.includes('ScriptStudioAdaptiveEditor'),
    false,
    'ScriptStudioView must not import or branch into ScriptStudioAdaptiveEditor'
  );

  // Mobile Studio Top Action Strip (Scripts ▾, Edit Brief, Inspector) with >= 44px targets
  assert.match(studioView, /data-testid="mobile-script-top-strip"/);
  assert.match(studioView, /data-testid="mobile-scripts-sheet-btn"/);
  assert.match(studioView, /data-testid="mobile-edit-brief-btn"/);
  assert.match(studioView, /data-testid="mobile-inspector-sheet-btn"/);

  // Guided Script exposed as primary CTA on mobile (both Library sheet and empty state)
  assert.match(studioView, /data-testid="empty-state-guided-script-btn"/);
  assert.doesNotMatch(
    studioView,
    /data-testid="empty-state-guided-script-btn"[\s\S]{0,300}hidden md:inline-flex/,
    'Guided Script empty state CTA must not be hidden on mobile'
  );
  assert.match(studioView, /testId="mobile-script-library-sheet"/);

  // Exact same 5-tab ScriptStudioDesktopInspector mounted inside MobileSheet
  const inspectorSheetStart = studioView.indexOf('testId="mobile-script-inspector-sheet"');
  assert.ok(inspectorSheetStart > -1, 'mobile-script-inspector-sheet must exist');
  const inspectorSheetEnd = studioView.indexOf('</MobileSheet>', inspectorSheetStart);
  const inspectorSheetSlice = studioView.slice(inspectorSheetStart, inspectorSheetEnd);
  assert.ok(inspectorSheetSlice.includes('<ScriptStudioDesktopInspector'));
  assert.ok(inspectorSheetSlice.includes('embeddedInSheet'));
  assert.match(studioInspector, /embeddedInSheet\?:\s*boolean/);
  assert.match(studioInspector, /grid-cols-5/);
  assert.match(studioInspector, /min-h-\[44px\]/);

  // Unified responsive canvas: no rigid min-w-[680px] Shot Sheet table
  assert.equal(
    studioCanvas.includes('min-w-[680px]'),
    false,
    'Shot Sheet must not use a rigid min-w-[680px] table that overflows mobile'
  );
  assert.match(studioCanvas, /hidden md:grid grid-cols-12/);
  assert.match(studioCanvas, /grid-cols-1 md:grid-cols-12/);
  assert.match(studioCanvas, /onFocusBeatIndex\?:\s*\(index:\s*number\)\s*=>\s*void/);

  // liveSurfaceContext tracks activeStudioInspectorTab and Wave 2 MobileSheet IDs
  assert.match(ecosystemBus, /'script-library'/);
  assert.match(ecosystemBus, /'script-inspector'/);
  assert.match(ecosystemBus, /activeStudioInspectorTab\?:/);
  assert.match(studioView, /activeStudioInspectorTab:/);
  assert.match(studioView, /activeBeatIndex:/);
});

test('Wave 2 Part 2 — Strategy Board achieves 100% mobile parity with zero hover or 22px tap traps', () => {
  const boardView = readSource('src/components/AiBoardWorkspaceView.tsx');
  const boardMobile = readSource('src/components/AiBoardMobileView.tsx');
  const boardCanvas = readSource('src/components/AiBoardCanvas.tsx');
  const ecosystemBus = readSource('src/utils/ecosystemBus.ts');

  // Board Actions MobileSheet wires all 10 hidden desktop utilities + Settings + Danger Zone
  assert.match(boardView, /data-testid="mobile-board-actions-btn"/);
  assert.match(boardView, /testId="mobile-board-actions-sheet"/);
  const expectedActionIds = [
    'mobile-board-action-all-boards',
    'mobile-board-action-repurpose',
    'mobile-board-action-search-cards',
    'mobile-board-action-board-notes',
    'mobile-board-action-version-history',
    'mobile-board-action-five-step',
    'mobile-board-action-quick-switcher',
    'mobile-board-action-share',
    'mobile-board-action-save-template',
    'mobile-board-action-export-md',
    'mobile-board-action-pin',
    'mobile-board-action-archive',
    'mobile-board-action-fullscreen',
    'mobile-board-action-delete',
  ];
  for (const id of expectedActionIds) {
    assert.ok(
      boardView.includes(`data-testid="${id}"`),
      `Board Actions MobileSheet must wire ${id}`
    );
  }
  // Closing Board Actions sheet cleanly before opening secondary drawer/modal
  assert.match(
    boardView,
    /const runMobileBoardAction = \(action: \(\) => void\) => \{\s*setMobileBoardActionsOpen\(false\);\s*action\(\);\s*\};/
  );

  // Mobile Library Dock MobileSheet exposes Vault, Notes, Scripts, Prompts, Templates
  assert.match(boardMobile, /data-testid="ai-board-mobile-add-library-btn"/);
  assert.match(boardMobile, /data-testid="ai-board-mobile-library-quick-btn"/);
  assert.match(boardCanvas, /onOpenMobileLibrary=\{onOpenMobileLibrary\}/);
  assert.match(boardView, /testId="mobile-board-library-sheet"/);
  for (const tab of ['vault', 'notes', 'scripts', 'prompts', 'templates']) {
    assert.ok(
      boardView.includes(`{ id: '${tab}'`),
      `Mobile Library sheet must include ${tab} category tab`
    );
  }
  assert.match(boardView, /handleDropVaultItemOnBoard\(item\)/);
  assert.match(boardView, /handleDropQuickNoteToBoard\(note\)/);
  assert.match(boardView, /handleDropScriptToBoard\(script\)/);
  assert.match(boardView, /handleAddPromptAsCanvasNode\(prompt\)/);
  assert.match(boardView, /handleRunPromptInChat\(prompt\)/);
  assert.match(boardView, /handleLaunchTemplate\(tpl\)/);

  // Hover-only Recent Boards trap eliminated on mobile & 22px card p-1 buttons replaced on mobile
  assert.equal(
    boardView.includes('hidden group-hover/rb:flex'),
    false,
    'Recent Boards must not use unprefixed hidden group-hover/rb:flex that traps touch users'
  );
  assert.match(boardView, /hidden md:group-hover\/rb:flex md:group-focus-within\/rb:flex/);
  assert.match(boardView, /data-testid=\{`mobile-recent-board-actions-\$\{b\.id\}`\}/);
  assert.match(boardView, /data-testid=\{`mobile-board-card-actions-\$\{b\.id\}`\}/);
  assert.match(boardView, /testId="mobile-board-item-actions-sheet"/);

  // Wave 2 mobile sheet IDs registered in ecosystemBus
  assert.match(ecosystemBus, /'board-actions'/);
  assert.match(ecosystemBus, /'board-library'/);
});

test('Wave 2 Part 3 — VideoRadar mobile cards expose Train Brain, visible Skip, DNA/Language context, and >=44x44px hit zones', () => {
  const radarCard = readSource('src/components/VideoRadarCard.tsx');
  const downloadMenu = readSource('src/components/ReelDownloadMenu.tsx');
  const linkToAgent = readSource('src/components/LinkToAgentButton.tsx');
  const feedView = readSource('src/components/ReelsResearchFeedView.tsx');
  const filtersSheet = readSource('src/components/VideoRadarFiltersSheet.tsx');

  // Train Brain visible on mobile & desktop (no hidden md:flex wrapper around Train Brain row)
  assert.match(radarCard, /data-testid=\{`videoradar-train-brain-btn-\$\{reel\.shortcode\}`\}/);
  assert.doesNotMatch(
    radarCard,
    /hidden md:flex[\s\S]{0,600}videoradar-train-brain-btn-/,
    'Train Brain quick actions row must be visible on mobile (< md), not hidden md:flex'
  );

  // Duplicate top-right mobile Skip button removed (Hide lives inside the single ••• menu)
  assert.doesNotMatch(
    radarCard,
    /videoradar-skip-btn-mobile-/,
    'Duplicate top-right mobile Skip button should stay removed in favor of ••• menu Hide action'
  );

  // >= 44x44px tap targets on mobile More/Hide menu, More like this, Download menu, LinkToAgent, and footer CTAs
  assert.match(radarCard, /reel-card-more-btn-[\s\S]{0,450}min-w-\[44px\] min-h-\[44px\]/);
  assert.match(radarCard, /videoradar-skip-btn-[\s\S]{0,450}min-h-\[44px\]/);
  assert.match(radarCard, /videoradar-more-like-this-btn-[\s\S]{0,650}min-h-\[44px\]/);
  assert.match(radarCard, /reel-save-vault-btn-[\s\S]{0,350}min-h-\[44px\]/);
  assert.match(radarCard, /reel-adapt-studio-btn-[\s\S]{0,450}min-h-\[44px\]/);
  assert.match(radarCard, /reel-details-btn-[\s\S]{0,450}min-h-\[44px\]/);
  assert.match(downloadMenu, /min-w-\[44px\] min-h-\[44px\] md:min-w-0 md:min-h-0/);
  assert.match(linkToAgent, /min-w-\[44px\] min-h-\[44px\] md:min-w-0 md:min-h-0/);

  // Language Auto-Filter folded into localized Filters badge on mobile; Creator DNA Niche & Language surfaced in VideoRadarFiltersSheet
  assert.match(feedView, /data-testid="videoradar-filters-btn"/);
  assert.match(feedView, /data-testid="videoradar-mobile-language-pill"/);
  assert.match(filtersSheet, /data-testid="videoradar-sheet-context-banner"/);
  assert.match(filtersSheet, /data-testid="videoradar-sheet-dna-niche-badge"/);
  assert.match(filtersSheet, /data-testid="videoradar-sheet-language-badge"/);
  assert.match(feedView, /effectiveTargetLanguage=\{effectiveTargetLanguage\}/);
});
