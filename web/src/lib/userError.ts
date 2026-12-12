/**
 * Convert technical runtime/HTTP/IPC errors into concise, user-facing Chinese
 * messages without exposing raw stack prefixes or English status texts.
 */

const PREFIX = /^(?:Error invoking remote method '[^']+':\s*)?(?:[A-Za-z]*Error:\s*)+/i;

const EXACT_OR_PATTERN: readonly [RegExp, string][] = [
  [/\bERR_INTERNET_DISCONNECTED\b|\bFailed to fetch\b|\bNetworkError\b|\bLoad failed\b/i, '网络连接失败，请检查网络后重试'],
  [/\bERR_NAME_NOT_RESOLVED\b|\bENOTFOUND\b/i, '无法解析地址，请检查网址或网络连接'],
  [/\bERR_CONNECTION_REFUSED\b|\bECONNREFUSED\b/i, '无法连接到目标服务'],
  [/\bERR_CONNECTION_RESET\b|\bECONNRESET\b/i, '连接已中断，请重试'],
  [/\bERR_CONNECTION_TIMED_OUT\b|\bERR_TIMED_OUT\b|\bETIMEDOUT\b|\bAbortError\b|\btimeout\b/i, '请求超时，请稍后重试'],
  [/\bERR_CERT_[A-Z_]+\b|\bERR_SSL_[A-Z_]+\b/i, '网站安全证书无效'],
  [/\bERR_BLOCKED_BY_CLIENT\b/i, '请求已被拦截'],
  [/\bERR_ABORTED\b/i, '页面加载已取消'],
  [/\bENOSPC\b|\bdisk full\b|\bInsufficient Storage\b/i, '存储空间不足，无法写入文件'],
  [/\bEACCES\b|\bEPERM\b|\bPermission denied\b/i, '没有足够的文件访问权限'],
  [/\bENOENT\b|\bno such file or directory\b/i, '找不到指定的文件或文件夹'],
  [/\bEEXIST\b|\bfile already exists\b/i, '目标文件已存在'],
  [/\bREVISION_CONFLICT\b|\bFile changed\b/i, '文件已被外部修改，请先处理冲突'],
  [/\bwrite unavailable\b/i, '文件写入服务暂不可用，请稍后重试'],
  [/\bsync temporarily unavailable\b/i, '同步服务暂不可用，请稍后重试'],
  [/\bService Unavailable\b/i, '服务暂不可用，请稍后重试'],
  [/\bInternal Server Error\b/i, '服务处理失败，请稍后重试'],
  [/\bBad Gateway\b|\bGateway Timeout\b/i, '网关连接失败，请稍后重试'],
  [/\bUnauthorized\b|\bInvalid token\b/i, '身份验证失败，请检查访问令牌'],
  [/\bForbidden\b/i, '无权执行此操作'],
];

const CJK = /[\u4e00-\u9fff]/;

function rawMessage(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object') {
    const record = error as { message?: unknown; error?: unknown };
    if (typeof record.message === 'string') return record.message;
    if (typeof record.error === 'string') return record.error;
  }
  return '';
}

function statusFrom(error: unknown): number | undefined {
  if (error && typeof error === 'object' && 'status' in error) {
    const value = (error as { status?: unknown }).status;
    if (typeof value === 'number') return value;
  }
  return undefined;
}

export function formatUserError(error: unknown, fallback = '操作失败，请重试'): string {
  const raw = rawMessage(error).replace(PREFIX, '').trim();
  if (!raw) {
    const status = statusFrom(error);
    if (status === 507) return '存储空间不足，无法写入文件';
    if (status === 503) return '服务暂不可用，请稍后重试';
    if (status === 500) return '服务处理失败，请稍后重试';
    if (status === 401) return '身份验证失败，请检查访问令牌';
    if (status === 403) return '无权执行此操作';
    if (status === 404) return '找不到指定的文件或资源';
    return fallback;
  }
  // If a Chinese message already wraps an English technical suffix like "无法保存磁盘版本的备份：disk full",
  // translate only the trailing technical cause when recognized.
  if (CJK.test(raw)) {
    const colon = raw.search(/[：:]\s*(?=[^：:]+$)/);
    if (colon > 0) {
      const head = raw.slice(0, colon);
      const tail = raw.slice(colon + 1).replace(PREFIX, '').trim();
      if (tail && !CJK.test(tail)) {
        for (const [pattern, friendly] of EXACT_OR_PATTERN) {
          if (pattern.test(tail)) return `${head}：${friendly}`;
        }
        return head;
      }
    }
    return raw;
  }
  for (const [pattern, friendly] of EXACT_OR_PATTERN) {
    if (pattern.test(raw)) return friendly;
  }
  const status = statusFrom(error);
  if (status === 507) return '存储空间不足，无法写入文件';
  if (status === 503) return '服务暂不可用，请稍后重试';
  if (status === 401) return '身份验证失败，请检查访问令牌';
  if (status === 403) return '无权执行此操作';
  if (status === 404) return '找不到指定的文件或资源';
  if (status && status >= 500) return '服务处理失败，请稍后重试';
  return raw;
}
