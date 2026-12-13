import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CANVAS_TOOLS_SIZE_STORAGE_KEY,
  loadCanvasToolsSize,
  sanitizeCanvasToolsSize,
  saveCanvasToolsSize,
  toggleCanvasToolsSize,
} from './canvasToolbarUtils';
import { resolveWorkspaceBrandName } from './aiBoardUtils';
import {
  AGENT_TUTORIAL_COURSES,
  BOARD_TEMPLATES,
  createStarterFiveStepAgentBoard,
} from '../data/aiBoardTemplates';

test('canvas toolbar size utility sanitizes, toggles, and persists cleanly', () => {
  assert.equal(sanitizeCanvasToolsSize('large'), 'large');
  assert.equal(sanitizeCanvasToolsSize('standard'), 'standard');
  assert.equal(sanitizeCanvasToolsSize('invalid'), 'standard');
  assert.equal(sanitizeCanvasToolsSize(null), 'standard');

  assert.equal(toggleCanvasToolsSize('standard'), 'large');
  assert.equal(toggleCanvasToolsSize('large'), 'standard');

  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
  };

  assert.equal(loadCanvasToolsSize(mockStorage), 'standard');
  saveCanvasToolsSize('large', mockStorage);
  assert.equal(store.get(CANVAS_TOOLS_SIZE_STORAGE_KEY), 'large');
  assert.equal(loadCanvasToolsSize(mockStorage), 'large');
});

test('resolveWorkspaceBrandName removes hardcoded MR fallback while honoring custom brand names', () => {
  assert.equal(resolveWorkspaceBrandName('', ''), 'My Workspace');
  assert.equal(resolveWorkspaceBrandName(undefined, 'Alex Rivera'), 'Alex Rivera');
  assert.equal(resolveWorkspaceBrandName('Studio Nova', 'Alex Rivera'), 'Studio Nova');
  assert.equal(resolveWorkspaceBrandName('MR', 'Alex Rivera'), 'MR');
});

test('default starter board and templates contain no hardcoded MR branding or MCP/API entries', () => {
  const starter = createStarterFiveStepAgentBoard();
  assert.equal(starter.title.includes('MR'), false);
  assert.equal(
    starter.nodes.some((n) => (n.title || '').includes('MR ') || (n.content || '').includes('MR ')),
    false
  );

  // Explicit custom brand names are still honored
  const customStarter = createStarterFiveStepAgentBoard('Nova Labs');
  assert.ok(customStarter.title.includes('Nova Labs'));

  assert.equal(
    BOARD_TEMPLATES.some((t) => t.id === 'tpl-pwr-api-webhook' || t.title.includes('MCP')),
    false
  );
  assert.equal(
    AGENT_TUTORIAL_COURSES.some((c) => c.id === 'tut-mcp-api' || c.title.includes('MCP')),
    false
  );
});
