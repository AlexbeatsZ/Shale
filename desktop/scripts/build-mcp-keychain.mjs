import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function buildMcpKeychain(arch) {
  const binary = fileURLToPath(new URL('../.gen/tunnel/' + arch + '/mcp-keychain', import.meta.url));
  const source = fileURLToPath(new URL('../native/macos/mcp-keychain.swift', import.meta.url));
  mkdirSync(path.dirname(binary), { recursive: true });
  execFileSync('xcrun', ['swiftc', '-O', '-target', arch + '-apple-macos13.0', source, '-o', binary], { stdio: 'inherit' });
  execFileSync('/usr/bin/codesign', ['--force', '--options', 'runtime', '--sign', 'Local Development Code Signing',
    '--identifier', 'io.github.alexbeatsz.shale.mcp-keychain', '--timestamp=none', binary], { stdio: 'inherit' });
  execFileSync('/usr/bin/codesign', ['-d', '-r-', binary], { stdio: 'inherit' });
}
