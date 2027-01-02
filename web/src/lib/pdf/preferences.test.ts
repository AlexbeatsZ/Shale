import { expect, it } from 'vitest';
import { pdfDarkPreference, restorePdfDarkPreferences } from './preferences';

it('defaults PDFs on and honors remembered off', () => {
  expect(pdfDarkPreference('中文/A.PDF', {})).toBe(true);
  expect(pdfDarkPreference('A.pdf', { 'A.pdf': false })).toBe(false);
});

it('restores only explicit boolean overrides', () => {
  expect(restorePdfDarkPreferences({ pdfDarkOverrides: { 'a.pdf': false, 'b.pdf': true, invalid: 'yes' } })).toEqual({ 'a.pdf': false, 'b.pdf': true });
  expect(restorePdfDarkPreferences({ pdfDarkOverrides: ['a.pdf'] })).toEqual({});
});
