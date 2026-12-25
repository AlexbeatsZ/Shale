import { describe, expect, it } from 'vitest';
import { sanitizePdfFilename, validatePdfExportRequest } from './pdfExport';

describe('pdfExport helpers', () => {
  it('sanitizes note paths and illegal filename characters into a .pdf name', () => {
    expect(sanitizePdfFilename('Agent/学习讨论: 微积分?.md')).toBe('学习讨论 微积分.pdf');
    expect(sanitizePdfFilename('notes/chapter-1.markdown')).toBe('chapter-1.pdf');
    expect(sanitizePdfFilename('report.pdf')).toBe('report.pdf');
    expect(sanitizePdfFilename('   ...   ')).toBe('Shale.pdf');
  });

  it('validates export requests and normalizes background color', () => {
    expect(validatePdfExportRequest({
      html: '<!doctype html><html><body>hello</body></html>',
      defaultFilename: 'folder/demo.md',
      backgroundColor: '#1E1E1E',
    })).toEqual({
      html: '<!doctype html><html><body>hello</body></html>',
      defaultFilename: 'demo.pdf',
      backgroundColor: '#1e1e1e',
    });

    expect(validatePdfExportRequest({
      html: '<html></html>',
      defaultFilename: '',
      backgroundColor: 'rgb(0,0,0)',
    })).toEqual({
      html: '<html></html>',
      defaultFilename: 'Shale.pdf',
      backgroundColor: undefined,
    });

    expect(() => validatePdfExportRequest(null)).toThrow('PDF 导出参数无效');
    expect(() => validatePdfExportRequest({ html: '   ', defaultFilename: 'a.md' })).toThrow('缺少可导出的文档内容');
  });
});
