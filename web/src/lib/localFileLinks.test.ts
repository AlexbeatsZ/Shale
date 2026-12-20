import { describe, expect, it } from 'vitest';
import { localFilePath } from './localFileLinks';

describe('localFilePath', () => {
  it('accepts absolute paths, file URLs and sandbox paths', () => {
    expect(localFilePath('/Users/meta/Movies/课件.assets/00043.jpg')).toBe('/Users/meta/Movies/课件.assets/00043.jpg');
    expect(localFilePath('file:///Users/meta/My%20File.docx')).toBe('/Users/meta/My File.docx');
    expect(localFilePath('sandbox:/mnt/data/整理稿.docx')).toBe('/mnt/data/整理稿.docx');
    expect(localFilePath('C:\\Users\\Meta\\整理稿.docx')).toBe('C:\\Users\\Meta\\整理稿.docx');
  });

  it('maps sandbox downloads to the owning page and decodes exactly once', () => {
    const id = 'a'.repeat(36);
    expect(localFilePath('sandbox:/mnt/data/课件%20%23%2520.md', id)).toBe('.shale-agent/outputs/' + id + '/课件 #%20.md');
    expect(localFilePath('//example.org/image.png', id)).toBeUndefined();
  });

  it('leaves vault and web links to the normal resolver', () => {
    expect(localFilePath('附件/图片.png')).toBeUndefined();
    expect(localFilePath('https://example.com/a')).toBeUndefined();
    expect(localFilePath('mailto:test@example.com')).toBeUndefined();
  });
});
