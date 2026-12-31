import type { Completion, CompletionContext, CompletionSource } from '@codemirror/autocomplete';
import type { EditorView } from '@codemirror/view';
import type { AgentBridge, AgentSkill } from '../../../desktop/src/agentTypes';
import { contextOf } from './renderContext';
import { vaultRequestIdentity } from './api';

type AgentSlashCompletionOptions = { host?: AgentBridge; pagePath: string };
const skillCache = new Map<string, Promise<AgentSkill[]>>();

function replacement(applyValue: string) {
  return (editor: EditorView, _completion: Completion, from: number, to: number) => {
    editor.dispatch({ changes: { from, to, insert: applyValue }, selection: { anchor: from + applyValue.length }, userEvent: 'input.complete' });
  };
}

function builtins(): Completion[] {
  return [
    { label: '/compact', detail: '压缩历史对话', type: 'keyword', apply: replacement('/compact ') },
    { label: '/压缩', detail: '压缩历史对话', type: 'keyword', apply: replacement('/compact ') },
    { label: '/task', detail: '加入同名学习任务，输入 - 退出', type: 'keyword', apply: replacement('/task ') },
    { label: '/任务', detail: '关联学习对话，按需互查', type: 'keyword', apply: replacement('/任务 ') },
    { label: '/dive', detail: '从当前内容创建学习分支', type: 'keyword', apply: replacement('/dive ') },
    { label: '/分支', detail: '从当前内容创建学习分支', type: 'keyword', apply: replacement('/dive ') },
    { label: '/rename', detail: '重命名当前对话', type: 'keyword', apply: replacement('/rename ') },
    { label: '/重命名', detail: '重命名当前对话', type: 'keyword', apply: replacement('/rename ') },
  ];
}

function loadSkills(host: AgentBridge | undefined, pagePath: string) {
  if (!host) return Promise.resolve<AgentSkill[]>([]);
  let pending = skillCache.get(pagePath);
  if (!pending) {
    pending = vaultRequestIdentity().then(vault => host.skills(vault, pagePath)).catch(() => []);
    skillCache.set(pagePath, pending);
  }
  return pending;
}

export function agentSlashCompletionSource(options: AgentSlashCompletionOptions): CompletionSource {
  return async context => {
    const view = context.view;
    if (!view || !contextOf(view).agentPageId || view.state.readOnly || view.composing) return null;
    const token = context.matchBefore(/\/[\p{L}\p{N}_:@.-]*$/u);
    if (!token || (token.from > 0 && !/\s/.test(view.state.sliceDoc(token.from - 1, token.from)))) return null;
    const skills = (await loadSkills(options.host, options.pagePath)).filter(skill => skill.manual && !skill.error);
    const skillCompletions: Completion[] = skills.map(skill => ({
      label: '/' + skill.id,
      detail: skill.name === skill.id ? '技能' : `技能 · ${skill.name}`,
      info: skill.description || undefined,
      type: 'keyword',
      apply: replacement('@' + skill.id + ' '),
    }));
    return { from: token.from, options: [...builtins(), ...skillCompletions], filter: true };
  };
}
