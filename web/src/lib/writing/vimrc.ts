export interface VimSnippet { name: string; enabled: boolean; content?: string; error?: string }
export interface VimMapping {
  mode: 'normal' | 'insert' | 'visual' | 'operatorPending' | '';
  lhs: string;
  rhs: string;
  noremap: boolean;
}

const modes = { n: 'normal', i: 'insert', v: 'visual', o: 'operatorPending' } as const;
// Vim.map(':name', ...) replaces the engine's Ex entry. Never shadow a
// built-in dispatch key, since Vim.unmap cannot restore that entry.
const reserved = new Set(('colo map im nm vm om no nn vn ino ono unmap mapc nmapc vmapc imapc omapc w u red se setl setg ' +
  'sor s start noh y pu delm marks reg v d j norm g shale obcommand write undo redo normal').split(' '));

/** Compile only mappings. Reading a Vault must never execute arbitrary Ex lines. */
export function parseVimSnippets(snippets: readonly VimSnippet[]) {
  const mappings = new Map<string, VimMapping>();
  const errors: string[] = [];
  let leader = '\\';
  const keys = (text: string) => text.replace(/<leader>/gi, () => leader)
    .replace(/<space>/gi, '<Space>').replace(/<esc>/gi, '<Esc>').replace(/<(?:cr|enter)>/gi, '<CR>');
  for (const file of snippets) {
    if (!file.enabled) continue;
    if (file.error) { errors.push(file.name + '：' + file.error); continue; }
    for (const [index, raw] of (file.content ?? '').split(/\r?\n/).entries()) {
      const line = raw.trim().replace(/^:\s*/, '');
      if (!line || line.startsWith('"')) continue;
      const report = (reason: string) => errors.push(file.name + ' 第 ' + (index + 1) + ' 行：' + reason);
      const setLeader = /^let\s+(?:g:)?mapleader\s*=\s*(["'])(.+)\1$/i.exec(line);
      if (setLeader) { leader = setLeader[2]; continue; }
      const alias = /^exmap\s+(\w+)\s+:?(.+)$/.exec(line);
      if (alias) {
        const [, name, command] = alias;
        if (!/^[a-zA-Z]\w*$/.test(name) || reserved.has(name) || name in Object.prototype) {
          report('Ex 命令名无效或已被占用'); continue;
        }
        if (!/^(?:(?:obcommand|shale)\s+\S+|normal\s+.+|w(?:rite)?|undo|redo)$/.test(command)) {
          report('请使用 obcommand 命令 ID、normal 按键序列或内置写入和撤销命令'); continue;
        }
        mappings.set(':' + name, { mode: '', lhs: ':' + name, rhs: ':' + command, noremap: false });
        continue;
      }
      const match = /^([nivo]?)(map|noremap|unmap)\s+(?:<silent>\s+)?(\S+)(?:\s+(.+))?$/i.exec(line);
      if (!match) { report('无法识别的映射，请检查命令、按键和目标'); continue; }
      const [, prefix, action, left, right] = match;
      const lhs = keys(left), unmap = action.toLowerCase() === 'unmap';
      if ((!unmap && !right) || (unmap && right) || (lhs.length > 1 && lhs.startsWith(':')) ||
          /^<(?:expr|buffer|script|unique|nowait)>$/i.test(lhs)) {
        report('映射参数无效'); continue;
      }
      if (/^:(?:obcommand|shale)(?:\s*<CR>)?$/i.test(right ?? '')) {
        report('请提供 Shale 命令 ID'); continue;
      }
      const targets = prefix ? [modes[prefix.toLowerCase() as keyof typeof modes]] : [modes.n, modes.v, modes.o];
      for (const mode of targets) {
        const key = mode + ':' + lhs;
        if (unmap) mappings.delete(key);
        else mappings.set(key, { mode, lhs, rhs: keys(right!), noremap: action.toLowerCase() === 'noremap' });
      }
    }
  }
  return { mappings: [...mappings.values()], errors };
}
