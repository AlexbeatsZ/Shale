import { execFile } from 'node:child_process';

// Pipe both directions. Never expose helper output via an exec error, argv or logs.
export function macMcpKeychain(binary: string, action: 'seal' | 'open' | 'background', input: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const fail = () => reject(new Error('无法访问 Shale 安全钥匙串，请解锁后重试'));
    // CryptoKit combined AES-GCM adds a 12-byte nonce and a 16-byte tag.
    const child = execFile(binary, [action], { encoding: 'buffer', maxBuffer: input.length + 28, timeout: 120000, env: {} },
      (error, output) => error || !output.length ? fail() : resolve(output));
    child.stdin!.on('error', fail);
    child.stdin!.end(input);
  });
}
