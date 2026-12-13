import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  stripMarkdownMultilineDisplay,
  stripMarkdownPlainText,
} from './markdownDisplay';

describe('stripMarkdownPlainText', () => {
  it('strips headings, bold, italic, code, bullets, links, and blockquotes into clean plain text', () => {
    const raw =
      '### **Hook Formula**\n> Lead with curiosity\n* Record `5-min` [Reel](https://example.com) with __clarity__ and _energy_';
    assert.equal(
      stripMarkdownPlainText(raw),
      'Hook Formula Lead with curiosity Record 5-min Reel with clarity and energy'
    );
  });

  it('handles non-string and empty inputs safely without throwing', () => {
    assert.equal(stripMarkdownPlainText(null), '');
    assert.equal(stripMarkdownPlainText(undefined), '');
    assert.equal(stripMarkdownPlainText('   '), '');
  });

  it('strips numbered list prefixes cleanly', () => {
    assert.equal(stripMarkdownPlainText('1. **First beat**\n2. `Second` beat'), 'First beat Second beat');
  });
});

describe('stripMarkdownMultilineDisplay', () => {
  it('preserves line breaks and formats raw markdown bullets cleanly', () => {
    const raw = '## Shoot Plan\n- **Open** with `35mm`\n* Cut on _beat_';
    assert.equal(
      stripMarkdownMultilineDisplay(raw),
      'Shoot Plan\n• Open with 35mm\n• Cut on beat'
    );
  });
});
