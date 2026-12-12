import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeStickyChromeBudgetPct,
  resolveFullscreenShortcutAction,
  resolveWorkspaceFullscreenClasses,
} from './viewportUtils.ts';

describe('viewportUtils fullscreen shortcuts & responsive helpers', () => {
  it('toggles fullscreen with F only outside text inputs and modals', () => {
    assert.equal(resolveFullscreenShortcutAction({ key: 'f', targetTagName: 'DIV' }, false, false), 'enter');
    assert.equal(resolveFullscreenShortcutAction({ key: 'F', targetTagName: 'BODY' }, true, false), 'exit');
    assert.equal(resolveFullscreenShortcutAction({ key: 'f', targetTagName: 'INPUT' }, false, false), 'none');
    assert.equal(resolveFullscreenShortcutAction({ key: 'f', targetTagName: 'TEXTAREA' }, false, false), 'none');
    assert.equal(resolveFullscreenShortcutAction({ key: 'f', targetIsContentEditable: true }, false, false), 'none');
    assert.equal(resolveFullscreenShortcutAction({ key: 'f', metaKey: true }, false, false), 'none');
    assert.equal(resolveFullscreenShortcutAction({ key: 'f', targetTagName: 'DIV' }, false, true), 'none');
  });

  it('exits fullscreen with Escape even from inputs unless blocked by modal', () => {
    assert.equal(resolveFullscreenShortcutAction({ key: 'Escape', targetTagName: 'TEXTAREA' }, true, false), 'exit');
    assert.equal(resolveFullscreenShortcutAction({ key: 'Escape', targetTagName: 'DIV' }, false, false), 'none');
    assert.equal(resolveFullscreenShortcutAction({ key: 'Escape', targetTagName: 'DIV' }, true, true), 'none');
  });

  it('builds safe-area 100dvh fullscreen container classes cleanly', () => {
    const fsClasses = resolveWorkspaceFullscreenClasses(true, 'flex-1 bg-slate-900', 'bg-[#070B0E]');
    assert.match(fsClasses, /fixed inset-0/);
    assert.match(fsClasses, /z-\[70\]/);
    assert.match(fsClasses, /h-\[100dvh\]/);
    assert.match(fsClasses, /px-safe/);
    assert.match(fsClasses, /bg-\[#070B0E\]/);

    assert.equal(
      resolveWorkspaceFullscreenClasses(false, 'flex-1 min-h-0 flex flex-col', 'bg-[#070B0E]'),
      'flex-1 min-h-0 flex flex-col'
    );
  });

  it('verifies mobile sticky chrome stays under the 15% iPhone viewport budget', () => {
    // TopBar h-11 (44px) + BottomNav h-[50px] = 94px
    const pctIphone14 = computeStickyChromeBudgetPct(44, 50, 844);
    const pctIphoneSE = computeStickyChromeBudgetPct(44, 50, 667);
    assert.ok(pctIphone14 <= 12, `Expected <=12% on 844px iPhone, got ${pctIphone14}%`);
    assert.ok(pctIphoneSE <= 15, `Expected <=15% on 667px iPhone SE, got ${pctIphoneSE}%`);
  });
});
