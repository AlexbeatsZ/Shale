import { describe, expect, it } from 'vitest';
import { formatUserError } from './userError';

describe('formatUserError', () => {
  it('strips JS and Electron IPC prefixes', () => {
    expect(formatUserError(new Error('文件保存失败'))).toBe('文件保存失败');
    expect(formatUserError("Error invoking remote method 'desktop:open': Error: 目标文件不存在")).toBe('目标文件不存在');
  });

  it('maps raw English network, HTTP, and filesystem errors to Chinese', () => {
    expect(formatUserError(new Error('write unavailable'))).toBe('文件写入服务暂不可用，请稍后重试');
    expect(formatUserError(new Error('sync temporarily unavailable'))).toBe('同步服务暂不可用，请稍后重试');
    expect(formatUserError(new Error('Failed to fetch'))).toBe('网络连接失败，请检查网络后重试');
    expect(formatUserError('ERR_NAME_NOT_RESOLVED')).toBe('无法解析地址，请检查网址或网络连接');
    expect(formatUserError({ status: 507, message: 'disk full' })).toBe('存储空间不足，无法写入文件');
  });

  it('translates trailing raw English causes inside Chinese wrappers', () => {
    expect(formatUserError(new Error('无法保存磁盘版本的备份：disk full'))).toBe('无法保存磁盘版本的备份：存储空间不足，无法写入文件');
    expect(formatUserError(new Error('无法保存磁盘版本的备份：unexpected raw code'))).toBe('无法保存磁盘版本的备份');
  });

  it('falls back cleanly on empty errors', () => {
    expect(formatUserError(null, '加载失败')).toBe('加载失败');
    expect(formatUserError({ status: 503 })).toBe('服务暂不可用，请稍后重试');
  });
});
