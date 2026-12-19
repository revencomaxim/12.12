import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterScriptsByCategoryTag,
  getVaultSubnavCategoryOptions,
  resolveVaultCategoryOnModeChange,
} from './vaultSubnavFilterUtils';
import type { ScriptBlueprint } from '../types/script';

function makeScript(id: string, category: string, isBanger = false): ScriptBlueprint {
  return {
    id,
    dayNumber: 1,
    seriesTotal: 1,
    title: `Script ${id}`,
    subtitle: 'Subtitle',
    category,
    targetLength: '30s',
    studioSetup: { framingAndLighting: 'Desk key light', bRollNeeded: 'Wide studio shot' },
    goal: 'Retention',
    audioDirection: 'Clean',
    caption: '',
    timeline: [],
    createdAt: '2026-12-19T00:00:00.000Z',
    updatedAt: '2026-12-19T00:00:00.000Z',
    performanceLog: isBanger
      ? {
          outcome: 'banger',
          views: 120000,
          saves: 4500,
          followersGained: 900,
          lesson: 'Strong contrast opening drove saves.',
          loggedAt: '2026-12-19T00:00:00.000Z',
        }
      : undefined,
  };
}

test('getVaultSubnavCategoryOptions builds blueprints options with Banger Winners and sorted unique tags', () => {
  const refs = [
    makeScript('1', 'Storytelling', true),
    makeScript('2', 'Breakdown', false),
    makeScript('3', 'Storytelling', false),
  ];

  const options = getVaultSubnavCategoryOptions({
    mode: 'blueprints',
    referenceScripts: refs,
    savedScripts: [],
    hookCategories: ['Curiosity Gap', 'Contrarian'],
  });

  assert.deepEqual(
    options.map((o) => o.value),
    ['All', 'Banger Winners', 'Breakdown', 'Storytelling']
  );
  assert.equal(options[0].label, 'All Categories (3)');
  assert.equal(options[1].label, 'Banger Winners (1)');
});

test('getVaultSubnavCategoryOptions builds hook bank options directly from hookCategories', () => {
  const options = getVaultSubnavCategoryOptions({
    mode: 'hooks',
    referenceScripts: [],
    savedScripts: [],
    hookCategories: ['Curiosity Gap', 'Contrarian'],
  });

  assert.deepEqual(
    options.map((o) => o.value),
    ['All', 'Curiosity Gap', 'Contrarian']
  );
});

test('filterScriptsByCategoryTag filters by All, Banger Winners, or exact category tag', () => {
  const scripts = [
    makeScript('1', 'Storytelling', true),
    makeScript('2', 'Breakdown', false),
    makeScript('3', 'Storytelling', false),
  ];

  assert.equal(filterScriptsByCategoryTag(scripts, 'All').length, 3);
  assert.deepEqual(
    filterScriptsByCategoryTag(scripts, 'Banger Winners').map((s) => s.id),
    ['1']
  );
  assert.deepEqual(
    filterScriptsByCategoryTag(scripts, 'Storytelling').map((s) => s.id),
    ['1', '3']
  );
});

test('resolveVaultCategoryOnModeChange preserves matching tags and falls back to All when absent', () => {
  const nextOptions = [
    { value: 'All', label: 'All Hook Categories' },
    { value: 'Curiosity Gap', label: 'Curiosity Gap' },
  ];

  assert.equal(resolveVaultCategoryOnModeChange('Curiosity Gap', nextOptions), 'Curiosity Gap');
  assert.equal(resolveVaultCategoryOnModeChange('Storytelling', nextOptions), 'All');
});
