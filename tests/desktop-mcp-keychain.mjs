import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron } from '@playwright/test';

// Explicit Mac integration test. Creates Shale's wrapping key if it does not
// exist. Only synthetic inputs travel over the helper pipes, never Vault data.
assert.equal(process.platform, 'darwin');
const first = await fs.realpath(process.argv[2]);
const second = process.argv[3] ? await fs.realpath(process.argv[3]) : first;
const parent = path.join(os.tmpdir(), '.agents');
await fs.mkdir(parent, { recursive: true });
const root = await fs.mkdtemp(path.join(parent, 'shale-mcp-keychain-'));
try {
  const vaultPath = path.join(root, 'vault');
  await fs.mkdir(vaultPath);
  await fs.writeFile(path.join(root, 'desktop-config.json'), JSON.stringify({ vaultPath }));
  let sealed;
  for (const [action, executablePath] of [['seal', first], ['background', second]]) {
    const helper = path.resolve(path.dirname(executablePath), '../Resources/mcp-tunnel/mcp-keychain');
    assert.equal(spawnSync(helper, ['seal'], { input: 'fixture' }).status, 2);
    const app = await electron.launch({ executablePath, args: ['--user-data-dir=' + root, '--use-mock-keychain', '--shale-test-background'] });
    try {
      const page = await app.firstWindow();
      await page.waitForURL(/^http:\/\/127\.0\.0\.1:/);
      const result = await app.evaluate((_, { helper, action, sealed }) => {
        const { spawnSync } = process.getBuiltinModule('child_process');
        const input = sealed ? Buffer.from(sealed, 'base64') : Buffer.from('fixture');
        const run = data => spawnSync(helper, [action], { input: data, timeout: 10000, env: {} });
        const { status, stdout } = run(input);
        if (action === 'seal') return { status, sealed: stdout.toString('base64') };
        input[0] ^= 1;
        return { status, matches: stdout.toString() === 'fixture', rejected: run(input).status === 7 };
      }, { helper, action, sealed });
      assert.equal(result.status, 0, action + ' failed');
      if (action === 'seal') sealed = result.sealed;
      else assert.deepEqual(result, { status: 0, matches: true, rejected: true });
    } finally { await app.close(); }
  }
  console.log('Mac keychain passed across two signed app launches, including caller and tamper rejection');
} finally { await fs.rm(root, { recursive: true, force: true }); }
