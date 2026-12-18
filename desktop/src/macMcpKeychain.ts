import { execFile } from 'node:child_process';

// Pipe both directions. Never expose helper output via an exec error, argv or logs.
export function macMcpKeychain(binary: string, action: 'seal' | 'open' | 'background', input: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const fail = () => reject(new Error('无法访问 Shale MCP 钥匙串，请解锁后点击连接'));
    const child = execFile(binary, [action], { encoding: 'buffer', maxBuffer: 32768, timeout: 120000, env: {} },
      (error, output) => error || !output.length ? fail() : resolve(output));
    child.stdin!.on('error', fail);
    child.stdin!.end(input);
  });
}
