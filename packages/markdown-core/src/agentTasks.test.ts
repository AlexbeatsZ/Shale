import { it, expect } from 'vitest';
import { DocumentSession } from './session.js';
import { agentPage, newAgentPage } from './agentPage.js';
import { setAgentTasks, taskFolders, taskName, taskPaths, withTaskPages } from './agentTasks.js';

const chapter = '学习/物化/热力学';
const local = chapter + '/_Task/_Task 第二章.md', parent = '学习/物化/_Task/Task 期末.md';

it('lists only enclosing folders, nearest first, and validates wikilinks', () => {
  expect(taskFolders(chapter + '/题.md', '学习')).toEqual([chapter + '/_Task', '学习/物化/_Task', '学习/_Task']);
  expect(taskFolders('学习副本/问.md', '学习')).toEqual([]);
  expect(taskName(parent)?.slice(1)).toEqual(['', '期末']);
  expect(taskName(local)?.slice(1)).toEqual(['_', '第二章']);
  expect(taskPaths(['[[../_Task/Task 越界]]', '[[学习/_Task/别的笔记]]', '[[学习/Task 无效]]'])).toEqual([]);
});

it('keeps explicit links only and never re-adds a dismissed default after reload', () => {
  const doc = new DocumentSession('问.md', newAgentPage('high', [local]), '', async () => ({}));
  const page = () => agentPage(doc.analysis)!;
  const id = page().id;
  expect(page().tasks).toEqual([local]);
  doc.edit(doc.snapshot.version, setAgentTasks(doc.analysis, [local, parent, parent]));
  expect(page().tasks).toEqual([local, parent]);
  doc.edit(doc.snapshot.version, setAgentTasks(doc.analysis, [parent]));
  expect(page().tasks).toEqual([parent]);
  doc.edit(doc.snapshot.version, setAgentTasks(doc.analysis, []));
  expect(doc.snapshot.text).not.toContain('tasks:');
  const reopened = new DocumentSession('问.md', doc.snapshot.raw, '', async () => ({}));
  expect(agentPage(reopened.analysis)).toEqual({id, effort:'high', messages:[]});
});

it('updates only generated links without duplicating pages or overwriting hand edits', () => {
  const body = '# 计划\n- [ ] 复习\n';
  const attached = withTaskPages(body, ['甲.md', '乙.md', '甲.md']);
  expect(attached.match(/\[\[甲\]\]/g)).toHaveLength(1);
  expect(withTaskPages(attached, ['乙.md', '甲.md'])).toBe(attached);
  const changed = withTaskPages(attached + '附注', ['丙.md']);
  expect(changed).toContain('[[丙]]');
  expect(changed).not.toContain('[[甲]]');
  expect(withTaskPages(changed, [])).toMatch(/^# 计划\n- \[ \] 复习\n+附注$/);
  expect(() => withTaskPages(attached.replace('## 参与对话', '自写内容'), [])).toThrow('手动修改');
});
