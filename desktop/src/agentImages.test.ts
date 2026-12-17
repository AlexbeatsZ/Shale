import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { it, expect } from 'vitest';
import { agentImages } from './agentImages';

it('reads only regular Vault pictures and rechecks changes before sending', async () => {
  const temp = path.join(os.tmpdir(), '.agents');
  await fs.mkdir(temp, { recursive: true });
  const dir = await fs.realpath(await fs.mkdtemp(path.join(temp, 'shale-image-')));
  const signal = AbortSignal.timeout(3000);
  try {
    await fs.mkdir(path.join(dir, '05 附件'));
    const name = '05 附件/图.png', file = path.join(dir, name);
    const png = Buffer.from('89504e470d0a1a0a', 'hex');
    await fs.writeFile(file, png);
    const messages = [{role:'user' as const, text:'问题', images:[name]}];
    const batch = await agentImages(dir, [name], signal);
    expect((await batch.encode(messages))[0].images).toEqual(['data:image/png;base64,' + png.toString('base64')]);
    expect(messages[0].images).toEqual([name]);
    await fs.writeFile(file, 'broken');
    await expect(batch.encode(messages)).rejects.toThrow('已变更');
    await expect((await agentImages(dir, [name], signal)).encode(messages)).rejects.toThrow('格式');
    for (const invalid of ['../x.png', '.git/x.png', 'x.md', 'https://example.org/x.png', file, 'missing.png'])
      await expect(agentImages(dir, [invalid], signal)).rejects.toThrow();
    if (process.platform !== 'win32') {
      await fs.symlink(path.dirname(file), path.join(dir, 'link'));
      await expect(agentImages(dir, ['link/图.png'], signal)).rejects.toThrow('无法读取');
    }
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});
