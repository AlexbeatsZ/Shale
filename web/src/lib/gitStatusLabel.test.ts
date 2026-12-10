import { expect, it } from 'vitest';
import { gitStatusLabel, type GitStatusView } from './gitStatusLabel';
const ready: GitStatusView = { enabled: true, isRepo: true, branch: 'main', clean: true, ahead: 0, behind: 0, modified: 0, notAdded: 0 };
it('distinguishes runtime support, disabled preferences, uninitialized repositories and read errors', () => {
  expect(gitStatusLabel(null, { android: true })).toBe('此设备不支持 Git');
  expect(gitStatusLabel(ready, { error: 'spawn git ENOENT' })).toBe('缺少 Git 运行环境');
  expect(gitStatusLabel(ready, { error: 'HTTP 503' })).toBe('Git 状态读取失败');
  expect(gitStatusLabel({ ...ready, enabled: false })).toBe('未启用 Git');
  expect(gitStatusLabel({ ...ready, isRepo: false })).toBe('Git 仓库未初始化');
  expect(gitStatusLabel({ ...ready, ahead: 2 })).toBe('git main ↑2');
});
