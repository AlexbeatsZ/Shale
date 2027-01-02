import { expect, it } from 'vitest';
import { workspaceContent } from './workspaceContent';

it('opens converted PDFs in the reader and keeps Office sources as ordinary attachments', () => {
  expect(workspaceContent(null, '课程/课件.PDF')).toBe('paged');
  for (const name of ['课件.ppt', '课件.PPTX', '操作指南.docx'])
    expect(workspaceContent(null, name)).toBe('attachment');
});
