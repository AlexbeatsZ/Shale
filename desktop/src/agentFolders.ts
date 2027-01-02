import { VaultFolderSchema } from '../../server/src/contracts/filePlacement';

export function projectChain(project?: string) {
  if (!project) return [];
  const parts = project.split('/');
  if (VaultFolderSchema.safeParse(project).data !== project || parts.some(reserved))
    throw Error('学习项目路径无效。');
  return parts.map((_, i) => parts.slice(0, i + 1).join('/'));
}

function reserved(part: string) {
  return part.startsWith('.') || /^(?:_prompts|_memory|_task|skills|tools)$/i.test(part);
}

export function projectName(folder: string, pagePath: string) {
  const parsed = VaultFolderSchema.safeParse(pagePath);
  if (!parsed.success || parsed.data !== pagePath || !/\.(md|markdown)$/i.test(pagePath))
    throw Error('请使用笔记库内的学习对话 Markdown 相对路径。');
  if (!folder || !pagePath.startsWith(folder + '/')) return;
  const parts = pagePath.slice(folder.length + 1).split('/').slice(0, -1);
  if (!parts.length || parts.some(reserved)) return;
  return parts.join('/');
}
