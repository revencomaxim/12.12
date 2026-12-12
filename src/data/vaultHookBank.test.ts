import assert from 'node:assert/strict';
import test from 'node:test';
import {
  VAULT_HOOK_BANK,
  VAULT_HOOK_CATEGORIES,
  filterVaultHooks,
  loadCustomVaultHooks,
  loadSavedVaultHookIds,
  parseHookTemplateSegments,
  sanitizeAdaptedHookVariants,
  saveCustomVaultHooks,
  saveSavedVaultHookIds,
  searchVaultHooks,
  type VaultHookItem,
} from './vaultHookBank';

test('VAULT_HOOK_BANK contains all 210 unique, non-empty structural hooks across 10 categories', () => {
  assert.equal(VAULT_HOOK_BANK.length, 210, 'Expected exactly 210 seed hooks');

  const ids = new Set<string>();
  const templates = new Set<string>();
  const categoryCount = new Map<string, number>();

  for (let i = 0; i < VAULT_HOOK_BANK.length; i++) {
    const hook = VAULT_HOOK_BANK[i];
    const expectedId = `hook-${String(i + 1).padStart(3, '0')}`;
    assert.equal(hook.id, expectedId, `Hook at index ${i} should have id ${expectedId}`);
    assert.ok(!ids.has(hook.id), `Duplicate hook id: ${hook.id}`);
    ids.add(hook.id);

    assert.ok(hook.template.trim().length > 15, `Hook ${hook.id} has empty or too short template`);
    assert.ok(
      hook.template.includes('[') && hook.template.includes(']'),
      `Hook ${hook.id} must include [BRACKETED] placeholders`,
    );
    assert.ok(!templates.has(hook.template), `Duplicate template found on ${hook.id}`);
    templates.add(hook.template);

    assert.ok(
      VAULT_HOOK_CATEGORIES.includes(hook.category),
      `Invalid category on ${hook.id}: ${hook.category}`,
    );
    categoryCount.set(hook.category, (categoryCount.get(hook.category) || 0) + 1);

    assert.ok(Array.isArray(hook.formats) && hook.formats.length > 0, `Missing formats on ${hook.id}`);
    assert.ok(hook.psychologyTag.trim().length > 0, `Missing psychologyTag on ${hook.id}`);
  }

  for (const cat of VAULT_HOOK_CATEGORIES) {
    assert.equal(categoryCount.get(cat), 21, `Expected 21 hooks in category "${cat}"`);
  }
});

test('parseHookTemplateSegments splits normal text and [BRACKETED] placeholders cleanly', () => {
  const segments = parseHookTemplateSegments(
    'How to [ACHIEVE DESIRED OUTCOME] in [SHORT TIMEFRAME] without [COMMON FRICTION].',
  );
  const placeholders = segments.filter((s) => s.isPlaceholder).map((s) => s.text);
  assert.deepEqual(placeholders, [
    '[ACHIEVE DESIRED OUTCOME]',
    '[SHORT TIMEFRAME]',
    '[COMMON FRICTION]',
  ]);
});

test('filterVaultHooks filters by category, format, keyword query, and saved/custom status', () => {
  const byCat = filterVaultHooks(VAULT_HOOK_BANK, {
    category: 'Contrarian & Myth-Breaking',
  });
  assert.equal(byCat.length, 21);

  const byFormat = filterVaultHooks(VAULT_HOOK_BANK, {
    category: 'Cinematic, Visual & Silent Pattern Interrupts',
    format: 'cinematic_visual',
  });
  assert.equal(byFormat.length, 21);

  const byKeyword = filterVaultHooks(VAULT_HOOK_BANK, {
    query: 'Chiaroscuro Ignition',
  });
  assert.equal(byKeyword.length, 1);
  assert.equal(byKeyword[0].id, 'hook-191');

  const savedOnly = filterVaultHooks(VAULT_HOOK_BANK, {
    onlySavedOrCustom: true,
    savedHookIds: ['hook-001', 'hook-190'],
  });
  assert.deepEqual(
    savedOnly.map((h) => h.id),
    ['hook-001', 'hook-190'],
  );
});

test('user-scoped custom hook and saved ID persistence isolates per userId', () => {
  const mem = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mem.set(k, v);
    },
  };

  const customHook: VaultHookItem = {
    id: 'custom-hook-1',
    category: 'Proof-First & Instant Visual Payoff',
    template: 'Watch how [MY CUSTOM LENS] transforms [DARK GYM CORNER] in 3 seconds.',
    formats: ['cinematic_visual', 'text_over_broll'],
    psychologyTag: 'Custom Lens Proof',
    isCustom: true,
  };

  saveCustomVaultHooks('user-alpha', [customHook], mockStorage);
  saveSavedVaultHookIds('user-alpha', ['hook-005', 'hook-024'], mockStorage);

  assert.equal(loadCustomVaultHooks('user-alpha', mockStorage).length, 1);
  assert.equal(loadCustomVaultHooks('user-beta', mockStorage).length, 0);
  assert.deepEqual(loadSavedVaultHookIds('user-alpha', mockStorage), ['hook-005', 'hook-024']);
  assert.deepEqual(loadSavedVaultHookIds('user-beta', mockStorage), []);
});

test('sanitizeAdaptedHookVariants strips 100% of raw [BRACKET] placeholders and enforces cinematic_visual silence', () => {
  const raw = [
    {
      style: 'Sharp Direct' as const,
      hookText: 'How to [LIGHT A DARK GYM] in [N] minutes without [EXPENSIVE LIGHTS].',
      onScreenText: '[SOLO GYM LIGHTING]',
      visualDirection: 'Side-key light at 45 degrees on [SUBJECT]',
      audioCue: 'Spoken voiceover line explaining the light',
      whyItWorks: 'Time compression for [TARGET AUDIENCE]',
    },
  ];

  const spokenVariants = sanitizeAdaptedHookVariants(
    raw,
    'talking_head',
    'solo gym lighting with Sony FX3',
  );
  assert.equal(spokenVariants.length, 3);
  for (const v of spokenVariants) {
    assert.ok(!v.hookText.includes('[') && !v.hookText.includes(']'), `Unresolved bracket in hookText: ${v.hookText}`);
    assert.ok(!v.onScreenText.includes('[') && !v.onScreenText.includes(']'), `Unresolved bracket in onScreenText: ${v.onScreenText}`);
    assert.ok(!v.visualDirection.includes('[') && !v.visualDirection.includes(']'));
  }

  const cinematicVariants = sanitizeAdaptedHookVariants(
    raw,
    'cinematic_visual',
    'solo gym lighting with Sony FX3',
  );
  assert.equal(cinematicVariants.length, 3);
  for (const v of cinematicVariants) {
    assert.ok(!v.hookText.includes('[') && !v.hookText.includes(']'));
    assert.ok(
      v.hookText.startsWith('VISUAL:'),
      `Expected cinematic_visual hookText to lead with VISUAL:, got: ${v.hookText}`,
    );
    assert.ok(
      !/spoken voiceover line/i.test(v.audioCue),
      `Expected cinematic_visual audioCue to strip spoken dialogue, got: ${v.audioCue}`,
    );
  }
});

test('searchVaultHooks returns format-compatible and query-relevant templates', () => {
  const cinematicHits = searchVaultHooks({
    query: 'macro foley silent lighting',
    productionFormat: 'cinematic_visual',
    limit: 5,
  });
  assert.equal(cinematicHits.length, 5);
  assert.ok(cinematicHits.every((h) => h.formats.includes('cinematic_visual')));
  assert.equal(cinematicHits[0].id, 'hook-190');

  const balancedSpread = searchVaultHooks({
    query: 'give me hooks for this video',
    limit: 10,
  });
  assert.equal(balancedSpread.length, 10);
  const categories = new Set(balancedSpread.map((h) => h.category));
  assert.equal(categories.size, 10, 'Default search with generic query should span all 10 categories');
});
