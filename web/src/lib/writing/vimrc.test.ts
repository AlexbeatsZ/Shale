import { expect, it } from 'vitest';
import { parseVimSnippets } from './vimrc';

it('layers maps by mode without executing commands or losing valid lines', () => {
  const { mappings, errors } = parseVimSnippets([
    { name: 'a.vimrc', enabled: true, content: [
      '" keys', 'let mapleader = ","', 'map <leader>x gg', 'unmap <leader>x',
      'nmap gZ gg', 'vmap gZ $', 'imap jk <esc>', 'vnoremap JJ J', 'inoremap kk <Esc>',
    ].join('\r\n') },
    { name: 'b.vimrc', enabled: true, content: [
      'nunmap gZ', ':nnoremap <silent> <Leader>b :bold<cr>', 'exmap bold obcommand editor:toggle-bold',
      'nnoremap incomplete', 'write', 'exmap w obcommand editor:undo', 'nmap <expr> x y',
    ].join('\n') },
    { name: 'c.vimrc', enabled: false, content: 'iunmap jk' },
  ]);
  expect(mappings).toEqual([
    { mode: 'visual', lhs: 'gZ', rhs: '$', noremap: false },
    { mode: 'insert', lhs: 'jk', rhs: '<Esc>', noremap: false },
    { mode: 'visual', lhs: 'JJ', rhs: 'J', noremap: true },
    { mode: 'insert', lhs: 'kk', rhs: '<Esc>', noremap: true },
    { mode: 'normal', lhs: ',b', rhs: ':bold<CR>', noremap: true },
    { mode: '', lhs: ':bold', rhs: ':obcommand editor:toggle-bold', noremap: false },
  ]);
  expect(errors).toHaveLength(4);
  expect(errors[0]).toContain('b.vimrc 第 4 行');
});
