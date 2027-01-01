import { expect, it } from 'vitest';
import { countWords } from './wordCount';

it.each([
  ['', 0],
  ['中英mixed-test中文 2026\r\n한국 かな', 10],
  ['... + -- 💬 _ ‼', 0],
  ['foo/bar   abc123 #数学\n\u00a0π² 𐐷 👀', 6],
  ['AあB漢C한D', 7],
  ['e\u0301 \u0301 300,000', 2],
  ['简体中文'.repeat(10_000), 40_000],
] as const)('counts mixed text consistently across repeated reads (case %#)', (text, expected) => {
  expect(countWords(text)).toBe(expected);
  expect(countWords(text)).toBe(expected);
});
