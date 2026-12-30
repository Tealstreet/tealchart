/**
 * Cuts text at whole visible characters. React Native's Hermes has no `Intl.Segmenter`, and may refuse
 * `\p{M}` in a pattern, so the marks are a table that `visibleCharacters.test.ts` checks against the engine.
 */

/** Unicode's combining marks: the gap from the end of the previous range, then its length, both base 36. */
const COMBINING_MARKS = [
  'lc-33 7o-6 7c-18 2 2-1 2-1 2 21-a 1d-k h 2u-6 3-5 3-1 2-3 10 v-q 2k-a 1n-8 a p-3 2-8 2-2 2-4 18-2',
  '1o-8 17-n 2-w 1j-2 2-h 2-6 b-1 u-2 1l 2-6 3-1 3-2 a b-1 r 3-2 1l 2-4 5-1 3-2 4 v-1 4 c-2 1l 2-7 2-2',
  '2-2 l-1 n-5 2-2 1l 2-6 3-1 3-2 8-2 b-1 v 1o-4 4-2 2-3 a 15-4 1k 2-6 2-2 2-3 8-1 c-1 u-2 1l 2-6 2-2',
  '2-3 8-1 c-1 g d-3 1k-1 2-6 2-2 2-3 a b-1 u-2 1z 5-5 2 2-7 j-1 1q 3-6 d-7 2r 3-8 c-6 22-1 s 2 2 5-1',
  '1e-j 2-1 6-a 2-z a 2t-j o-3 5-2 2-2 3-6 4-3 e-b 2 b-3 jk-2 qb-3 t-2 u-1 v-1 1t-v a 1a-2 2 3a-1 z',
  '3b-b 5-b 64-4 1m-9 2-s 3 1d-19 3-b l-4 1c-g 13-8 d-2 v-c 1l-d 1d-j 49-2 2-k 5 7 3-2 5j-1r k1-w 2db-2',
  '3y 2p-v ff-5 2y-1 n9x-3 2-9 x-1 29-1 7l 4 5 o-4 5 2c-1 1f-h r-h e 13-7 q-c 19-3 1c-d 11 1w-d d 9-1',
  '1a-2 1f 2-2 3-1 6-1 2 16-4 6-1 6l-7 2-1 fn5 ki-f h-f r2 6b 46-4 1af-2 2-1 6-3 15-2 5 4m-1 fy-3 1u-4',
  '8u-1 26-5 1z-a 1e-3 3f-2 1i-e 16 3-1 b-3 1a-a 8 1q-2 11-d h-1 19 d-2 1d-d 9-3 2-1 2l-b 7 3 4e-b m-3',
  '1k-1 2-6 3-1 3-2 a b-1 3-6 4-4 1w-8 2 3 2-3 2-4 2 f-1 2b-h o 2a-j 6k-6 3-8 s-1 2b-g 2z-c 2u-e 75-e',
  '6u-5 2-1 3-3 2 2-1 3y-6 3-6 4 t-9 15-6 2-3 9 a-a 1b-f 5j-7 5k-7 2-7 2b-l 2-d 3f-5 4 2-1 2-6 2 1v-4',
  '2-1 2-4 9o-3 a-1 2 1d-6 4-4 o 44m 7-e 8uh-h 1xd-4 1o-6 t5 2-1i 8-3 2a c-1 f58-1 3mq-19 3-m f3-4 4-5',
  '9-7 3-6 v-3 45-2 1j0-1i 5-1d 9 f n-4 2-e 11t-6 2-g 3-6 2-1 2-4 2t 4h-6 ag 1q-3 e5-3 73-1 6s 3 8-1 6',
  'd7-6 32-6',
].join(' ');

let markRanges: { from: number; to: number }[] | null = null;

function readMarkRanges(): { from: number; to: number }[] {
  let previous = 0;
  return COMBINING_MARKS.split(' ').map((entry) => {
    const [gap, length = '0'] = entry.split('-');
    const from = previous + Number.parseInt(gap, 36);
    previous = from + Number.parseInt(length, 36);
    return { from, to: previous };
  });
}

export function isCombiningMark(codePoint: number): boolean {
  if (codePoint < 0x300) return false;
  markRanges ??= readMarkRanges();
  let low = 0;
  let high = markRanges.length - 1;
  while (low <= high) {
    const middle = (low + high) >>> 1;
    if (codePoint > markRanges[middle].to) low = middle + 1;
    else if (codePoint < markRanges[middle].from) high = middle - 1;
    else return true;
  }
  return false;
}

const JOINER = 0x200d;
const isFlagLetter = (codePoint: number) => codePoint >= 0x1f1e6 && codePoint <= 0x1f1ff;
const isSkinTone = (codePoint: number) => codePoint >= 0x1f3fb && codePoint <= 0x1f3ff;
/** The letters that spell a region into a flag such as Scotland's. */
const isEmojiTag = (codePoint: number) => codePoint >= 0xe0020 && codePoint <= 0xe007f;

/** The visible characters of a text (Thai and Lao AM, 0xe33 and 0xeb3, hang on the letter before them): a letter with its accents, a flag, or a joined emoji is one. */
export function splitVisibleCharacters(text: string): string[] {
  const characters: string[] = [];
  let previous = 0;
  let flagLetters = 0;
  for (const part of text.normalize('NFC')) {
    const codePoint = part.codePointAt(0) ?? 0;
    const completesFlag = isFlagLetter(codePoint) && flagLetters % 2 === 1;
    // A joiner holds pictures together; between letters it only shapes them.
    const isJoined = previous === JOINER && codePoint >= 0x2190;
    const extendsLast =
      codePoint === JOINER ||
      codePoint === 0x200c ||
      codePoint === 0xe33 ||
      codePoint === 0xeb3 ||
      isCombiningMark(codePoint) ||
      isSkinTone(codePoint) ||
      isEmojiTag(codePoint) ||
      isJoined ||
      completesFlag;
    flagLetters = isFlagLetter(codePoint) ? flagLetters + 1 : 0;
    if (extendsLast && characters.length > 0) characters[characters.length - 1] += part;
    else characters.push(part);
    previous = codePoint;
  }
  return characters;
}
