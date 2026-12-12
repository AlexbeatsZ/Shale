/** Status reporting must not confuse an unavailable runtime/repository with the preference. */
export interface GitStatusView {
  enabled: boolean; isRepo: boolean; clean: boolean; branch: string;
  ahead: number; behind: number; modified: number; notAdded: number;
}
export function gitStatusLabel(status: GitStatusView | null, { android = false, error = '' } = {}): string {
  if (android) return '此设备不支持 Git';
  if (error) return /(?:ENOENT|not found|not recognized|找不到)/i.test(error) ? '缺少 Git 运行环境' : 'Git 状态读取失败';
  if (!status) return 'Git';
  if (!status.enabled) return '未启用 Git';
  if (!status.isRepo) return 'Git 仓库未初始化';
  return status.clean
    ? `Git ${status.branch}${status.ahead ? ` ↑${status.ahead}` : ''}${status.behind ? ` ↓${status.behind}` : ''}`
    : `${status.modified + status.notAdded} 项未提交`;
}
