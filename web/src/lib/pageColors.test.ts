import { expect, it } from 'vitest';
import { pageColorsCss, pagePalette } from './pageColors';
import { UiSettingsSchema } from '../../../server/src/contracts/uiSettings';

it('keeps defaults and validates page colors independently of the accent', () => {
  expect(pageColorsCss()).toBe('');
  expect(UiSettingsSchema.parse({})).toMatchObject({ pageColorLight: '#ffffff', pageColorDark: '#1e1e1e' });
  expect(UiSettingsSchema.safeParse({ pageColorLight: '#fff' }).success).toBe(false);
  expect(pageColorsCss('red;}body{')).toBe('');
  expect(pageColorsCss(undefined, '#182028')).not.toContain('.theme-light');
  expect(pageColorsCss(undefined, '#182028')).toContain('.pdf-pages');
  expect(pageColorsCss(undefined, '#182028')).toContain('.virtual-document-scroll');
});
it('shifts each channel independently, clamping at the sRGB limits', () => {
  expect(pagePalette('pageColorDark', '#182028')).toMatchObject({ surface: '#1f272f', nested: '#262e36', border: '#414951' });
  expect(pagePalette('pageColorLight', '#f8f4e8')).toMatchObject({ surface: '#f3efe3', nested: '#eeeade' });
  expect(pagePalette('pageColorDark', '#fe0afa').nested).toBe('#ff18ff');
  expect(pagePalette('pageColorLight', '#030af8').nested).toBe('#0000ee');
});
it('keeps text visible when page brightness crosses modes', () => {
  expect(pagePalette('pageColorDark', '#ffffff').text).toBe('#000000');
  expect(pagePalette('pageColorLight', '#000000').text).toBe('#ffffff');
});
