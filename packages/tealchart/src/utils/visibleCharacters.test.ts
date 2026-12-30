import { describe, expect, it } from 'vitest';

import { isCombiningMark, splitVisibleCharacters } from './visibleCharacters';

describe('visible characters', () => {
  it('knows every combining mark the engine knows, and no other', () => {
    const wrong: number[] = [];
    for (let codePoint = 0; codePoint <= 0x1ffff; codePoint += 1) {
      if (codePoint >= 0xd800 && codePoint <= 0xdfff) continue;
      const text = String.fromCodePoint(codePoint);
      // A character a newer Unicode added is unassigned to an older engine, so only assigned ones can differ.
      if (/\p{Cn}/u.test(text)) continue;
      if (isCombiningMark(codePoint) !== /\p{M}/u.test(text)) wrong.push(codePoint);
    }
    expect(wrong).toEqual([]);
  });

  it.each([
    ['plain', 'Ana 7'],
    ['a decomposed accent', 'Ame\u0301lie'],
    ['stacked accents', 'a\u0302\u0301\u0323b'],
    ['a family', '👨‍👩‍👧‍👦x'],
    ['a skin tone', '👋🏽👋'],
    ['flags', '🇸🇬🇯🇵🇳'],
    ['a regional flag', '🏴󠁧󠁢󠁳󠁣󠁴󠁿!'],
    ['a rainbow flag and a heart', '🏳️‍🌈❤️'],
    ['a keycap', '1️⃣2'],
    ['Thai', 'กำลังใจ'],
    ['Hebrew points', 'שָׁלוֹם'],
    ['Japanese and Korean', 'トレーダー 한국'],
  ])('splits %s like the platform segmenter', (_name, text) => {
    const segments = [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(text.normalize('NFC'))];
    expect(splitVisibleCharacters(text)).toEqual(segments.map(({ segment }) => segment));
  });
});
