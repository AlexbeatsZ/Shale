import { BrowserWindow, Menu, shell } from 'electron';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { agentModes, agentMemoryModes, type AgentMemoryMode, type AgentAccess, type AgentMode, type AccessChange } from './agentTypes';
import { listMcpPacks } from './agentMcp';
import { agentVault } from './agentPrompts';

interface Policy { mode: AgentMode; memory: AgentMemoryMode; defaultEffort: string; autoSkill: boolean; approved: Record<string, string> }

function validMemoryMode(value: unknown): value is AgentMemoryMode {
  return typeof value === 'string' && Object.hasOwn(agentMemoryModes, value);
}

export async function packsDirectory(dataDir: string, key: string, create = false) {
  const { root, folder } = await agentVault(dataDir, key);
  if (!folder) return undefined;
  const parts = [...folder.split('/'), 'Prompts', 'Skills'];
  let dir = root;
  // Check each existing parent before creating children. A recursive mkdir could
  // otherwise write through a link even when Skills does not exist yet.
  for (const part of parts) {
    dir = path.join(dir, part);
    if (create) await fs.mkdir(dir, { mode: 0o700 }).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== 'EEXIST') throw e;
    });
    const stat = await fs.lstat(dir).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== 'ENOENT' || create) throw e;
    });
    if (!stat) return path.join(root, ...parts);
    if (!stat.isDirectory() || path.relative(dir, await fs.realpath(dir)))
      throw Error('学习目录、Prompts 和 Skills 必须是仓库中的普通目录，不能使用符号链接。');
  }
  return dir;
}

// Native selection is the only way to grant machine access. No IPC field can set a mode.
function choose(win: BrowserWindow, current: AgentMode) {
  return new Promise<AgentMode>(resolve => {
    const menu = Menu.buildFromTemplate((Object.keys(agentModes) as AgentMode[]).map(mode => ({
      type: 'radio', label: agentModes[mode], checked: mode === current, click: () => resolve(mode),
    })));
    menu.popup({ window: win, callback: () => setImmediate(() => resolve(current)) });
  });
}

export function accessStore(root: string, dataDir: string, revoke: (key: string) => void) {
  const file = (key: string) => path.join(root, 'permissions', key + '.json');
  async function stored(key: string): Promise<Policy> {
    if (!/^[\w-]{43}$/.test(key)) throw Error('仓库无效。');
    try {
      const data = JSON.parse(await fs.readFile(file(key), 'utf8'));
      return { mode: Object.hasOwn(agentModes, data.mode) ? data.mode : 'vault', autoSkill: data.autoSkill !== false,
        memory: data.memory === undefined ? 'auto' : validMemoryMode(data.memory) ? data.memory : 'off',
        defaultEffort: typeof data.defaultEffort === 'string' && /^[\w-]{0,32}$/.test(data.defaultEffort) ? data.defaultEffort : '',
        approved: data.approved && typeof data.approved === 'object' && !Array.isArray(data.approved) ? data.approved : {} };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw Error('无法读取学习对话权限。');
      return { mode: 'vault', memory: 'auto', defaultEffort: '', autoSkill: true, approved: {} };
    }
  }
  async function read(key: string) {
    const policy = await stored(key);
    const approved: Record<string, string> = {};
    if (Object.keys(policy.approved).length) {
      const dir = await packsDirectory(dataDir, key);
      if (dir) for (const { id, fingerprint } of await listMcpPacks(dir)) {
        if (fingerprint && policy.approved[id] === fingerprint) approved[id] = fingerprint;
      }
    }
    return { ...policy, approved, enabled: Object.keys(approved) };
  }
  async function access(win: BrowserWindow, key: string, change?: AccessChange): Promise<AgentAccess> {
    const packs = await packsDirectory(dataDir, key, change === 'folder');
    const policy = await stored(key);
    const list = packs ? await listMcpPacks(packs) : [];
    if (change === 'folder') {
      if (!packs) throw Error('请先在「设置 → 文件与链接」中配置学习对话文件夹。');
      if (await shell.openPath(packs)) throw Error('无法打开工具目录。');
    } else if (change) {
      const before = JSON.stringify(policy);
      if (change === 'choose') policy.mode = await choose(win, policy.mode);
      else if ('memory' in change && validMemoryMode(change.memory)) policy.memory = change.memory;
      else if ('defaultEffort' in change && typeof change.defaultEffort === 'string' && /^[\w-]{0,32}$/.test(change.defaultEffort)) policy.defaultEffort = change.defaultEffort;
      else if ('autoSkill' in change && typeof change.autoSkill === 'boolean') policy.autoSkill = change.autoSkill;
      else if ('pack' in change && typeof change.enabled === 'boolean') {
        const entry = list.find(p => p.id === change.pack);
        if (!entry?.fingerprint) throw Error('请检查工具包配置。');
        if (change.enabled) policy.approved[entry.id] = entry.fingerprint;
        else delete policy.approved[entry.id];
      } else throw Error('无效的学习对话设置。');
      if (before !== JSON.stringify(policy)) {
        await agentVault(dataDir, key);
        const target = file(key), temp = target + '.' + randomUUID();
        await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
        try {
          await fs.writeFile(temp, JSON.stringify(policy), { flag: 'wx', mode: 0o600 });
          await fs.rename(temp, target);
        } finally { await fs.rm(temp, { force: true }); }
        if (change === 'choose' || 'pack' in change || 'memory' in change) revoke(key);
        for (const w of BrowserWindow.getAllWindows()) w.webContents.send('agent:access-change');
      }
    }
    return { mode: policy.mode, memory: policy.memory, defaultEffort: policy.defaultEffort, autoSkill: policy.autoSkill,
      packs: list.map(({ fingerprint, ...pack }) => ({ ...pack, enabled: !!fingerprint && policy.approved[pack.id] === fingerprint })) };
  }
  // A native menu may stay open while a second window changes settings.
  // Serialize mutations so an old toggle cannot restore a revoked permission.
  let pending = Promise.resolve();
  return { read, access(win: BrowserWindow, key: string, change?: AccessChange) {
    if (!change) return access(win, key);
    const result = pending.then(() => access(win, key, change));
    pending = result.then(() => {}, () => {});
    return result;
  } };
}
