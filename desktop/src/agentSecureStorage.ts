import { safeStorage } from 'electron';
import { macMcpKeychain } from './macMcpKeychain';

export interface AgentSecureStorage {
  encrypt(value: string): Promise<string>;
  decrypt(serialized: string): Promise<{ result: string; legacy: boolean }>;
}

function electronStorage(legacy = false): AgentSecureStorage {
  return {
    async encrypt(value) {
      if (typeof safeStorage.isEncryptionAvailable === 'function' && !await safeStorage.isEncryptionAvailable())
        throw new Error('系统密钥存储不可用');
      return (await safeStorage.encryptStringAsync(value)).toString('base64');
    },
    async decrypt(serialized) {
      if (typeof safeStorage.isEncryptionAvailable === 'function' && !await safeStorage.isEncryptionAvailable())
        throw new Error('系统密钥存储不可用');
      return { result: (await safeStorage.decryptStringAsync(Buffer.from(serialized, 'base64'))).result, legacy };
    },
  };
}

export function createAgentSecureStorage(helper?: string): AgentSecureStorage {
  if (!helper) return electronStorage(false);
  return {
    async encrypt(value) {
      return 'mac1:' + (await macMcpKeychain(helper, 'seal', Buffer.from(value))).toString('base64');
    },
    async decrypt(serialized) {
      if (serialized.startsWith('mac1:')) {
        const result = (await macMcpKeychain(helper, 'background', Buffer.from(serialized.slice('mac1:'.length), 'base64'))).toString();
        return { result, legacy: false };
      }
      const fallback = electronStorage(true);
      return fallback.decrypt(serialized);
    },
  };
}
