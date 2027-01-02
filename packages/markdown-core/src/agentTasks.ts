import { parseYamlSource } from './properties.js';
import { changesBetween } from './source.js';
import type { MarkdownModel } from './syntax.js';

export const taskFolder = (path: string) => path === '_Task' || path.endsWith('/_Task');
export const parentFolder = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')));
export const taskName = (path: string) => /(?:^|\/)_Task\/(_?)Task ([^/\r\n]+)\.md$/.exec(path);
export const taskLink = (path: string) => '[[' + path.replace(/\.md$/i, '') + ']]';

export function taskFolders(page: string, root: string) {
  const paths: string[] = [];
  let folder = parentFolder(page);
  if (root && !page.startsWith(root + '/')) return [];
  for (;;) {
    paths.push((folder ? folder + '/' : '') + '_Task');
    if (!folder || folder === root) break;
    folder = parentFolder(folder);
  }
  return paths;
}

export function taskPaths(raw: unknown) {
  if (!Array.isArray(raw)) return [];
  const files = new Set<string>();
  for (const value of raw) {
    if (typeof value !== 'string' || !value.startsWith('[[') || !value.endsWith(']]')) continue;
    const file = value.slice(2, -2) + '.md';
    if (taskName(file) && file.split('/').every(part => part && !part.startsWith('.') && !/[\\:\r\n\0]/.test(part))) files.add(file);
  }
  return [...files];
}

export function setAgentTasks(model: MarkdownModel, paths: string[]) {
  if (!model.frontmatter) throw Error('缺少对话属性。');
  const { to } = model.frontmatter;
  const yaml = parseYamlSource(model.text.slice(4, to).replace(/\n---[ \t]*\n?$/, ''), true);
  if (yaml.errors.length || yaml.get('shale-page') !== 'agent') throw Error('对话属性格式错误。');
  const links = [...new Set(paths)].map(taskLink);
  if (links.length) yaml.set('agent-tasks', links);
  else yaml.delete('agent-tasks');
  const head = '---\n' + yaml.toString().replace(/\n?$/, '\n') + '---\n';
  return changesBetween(model.text, head + model.text.slice(to));
}

const start = '<!-- shale-task-pages -->', end = '<!-- /shale-task-pages -->';
export function withTaskPages(text: string, pages: string[]) {
  const at = text.indexOf(start), stop = text.indexOf(end);
  if (at !== text.lastIndexOf(start) || stop !== text.lastIndexOf(end) ||
    (at < 0) !== (stop < 0) || stop < at) throw Error('任务的对话引用标记不完整，请检查任务笔记。');
  const links = [...new Set(pages)].sort().map(path => '- ' + taskLink(path));
  const block = links.length ? [start, '## 参与对话', '', ...links, end].join('\n') : '';
  if (at < 0) return block ? text + (text && !text.endsWith('\n') ? '\n\n' : text ? '\n' : '') + block + '\n' : text;
  const region = text.slice(at + start.length, stop);
  if (!/^\n## 参与对话\n\n(?:- \[\[.+\]\]\n)+$/.test(region))
    throw Error('自动引用区域已被手动修改，请将自定义文字移到标记外。');
  if (block) return text.slice(0, at) + block + text.slice(stop + end.length);
  const before = text.slice(0, at);
  const after = text.slice(stop + end.length);
  return (before.endsWith('\n\n') ? before.slice(0, -1) : before) + after.replace(/^\n/, '');
}
