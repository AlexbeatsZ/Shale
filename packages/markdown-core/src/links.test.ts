import { expect, it } from 'vitest';
import { parseLinkTarget, resolveTarget } from './links.js';

it('resolves relative links from the source note and preserves fragment semantics', () => {
  expect(parseLinkTarget('Note#^block|alias')).toMatchObject({ path: 'Note', fragment: '^block', alias: 'alias' });
  expect(resolveTarget('../Shared/Note#Heading', 'Folder/Source.md', ['Shared/Note.md', 'Elsewhere/Note.md']))
    .toMatchObject({ path: 'Shared/Note.md', fragment: 'Heading', status: 'resolved' });
  expect(resolveTarget('Note', 'Source.md', ['A/Note.md', 'B/Note.md']).status).toBe('ambiguous');
});

it('rejects scoped typed identities while preserving ordinary blocks and external URLs', () => {
  expect(resolveTarget('note.md#^eq-energy', 'source.md', ['note.md']).status).toBe('denied');
  expect(resolveTarget('#%5Eproof-energy', 'note.md', ['note.md']).status).toBe('denied');
  expect(resolveTarget('note.md#^ordinary', 'source.md', ['note.md'])).toMatchObject({ status: 'resolved', fragment: '^ordinary' });
  expect(resolveTarget('https://example.org/#^eq-energy', '', []).status).toBe('external');
});
