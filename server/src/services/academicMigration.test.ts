import { expect,it } from 'vitest';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { analyzeMarkdown, contentTargets } from '@shale/markdown-core';
const exec=promisify(execFile);
it('moves unique legacy title and interior anchors to canonical Callout footers without changing content',async()=>{
 const root=await fs.mkdtemp('/tmp/.agents/shale-reference-migration-'),vault=path.join(root,'vault'),out=path.join(root,'preview');
 const raw='\ufeff> [!question]- Title ^callout-title\r\n\r\n> [!proof] Derivation\r\n> Intro ^callout-middle\r\n> More detail\r\n\r\n> [!proof] Math\r\n> $$x$$ ^callout-math\r\n';
 try{
  await fs.mkdir(vault);await fs.writeFile(path.join(vault,'source.md'),raw);
  const script=path.resolve('scripts/migrate-academic-references.mjs');
  await exec(process.execPath,[script,'--vault',vault,'--out',out]);
  const plan=JSON.parse(await fs.readFile(path.join(out,'plan.json'),'utf8'));
  expect(plan.issues).toEqual([]);expect(plan.anchorRepairs).toHaveLength(2);
  await exec(process.execPath,[script,'--apply-plan',path.join(out,'plan.json')]);
  const next=await fs.readFile(path.join(vault,'source.md'),'utf8');
  expect(next.startsWith('\ufeff')).toBe(true);expect(next.replace(/\r\n/g,'')).not.toContain('\n');
  expect(next).toContain('> [!question]- Title\r\n>\r\n> ^question-title');
  expect(next).toContain('> Intro\r\n> More detail\r\n>\r\n> ^proof-middle');
  expect(contentTargets(analyzeMarkdown(next.replace(/^\ufeff/,'').replace(/\r\n/g,'\n'))).targets.map(target=>target.id)).toEqual(['question-title','proof-middle','proof-math']);
  await exec(process.execPath,[script,'--restore-plan',path.join(out,'plan.json')]);
  expect(await fs.readFile(path.join(vault,'source.md'),'utf8')).toBe(raw);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
it('dry-runs semantic IDs, scoped references and defined pipe effects; apply/restore preserve bytes and refuse later edits',async()=>{
 const root=await fs.mkdtemp('/tmp/.agents/shale-reference-migration-'),vault=path.join(root,'vault'),out=path.join(root,'preview');
 const file='\ufeff> [!proof] Title\r\n> body\r\n>\r\n> ^callout-energy-balance\r\n\r\n[one|two]\r\n- item\r\n\r\n^range-pair:start\r\n\r\nrange body\r\n\r\n^range-pair:end\r\n\r\n> [!callout] Actual raw type\r\n> body ^callout-current\r\n\r\n[[^callout-current]]\r\n';
 const refs='[[^callout-energy-balance|Alias]] ![[source.md#^callout-energy-balance]] [[source.md#^range-pair]]\n\n`[[^callout-energy-balance]]`\n\n```md\n[one|two]\n- literal\n```';
 try{
  await fs.mkdir(path.join(vault,'.shale/blocks'),{recursive:true});
  await fs.writeFile(path.join(vault,'.shale/blocks/blocks.jsonc'),'{"definitions":[{"names":["one"]},{"names":["two"]}]}');
  await fs.writeFile(path.join(vault,'source.md'),file);await fs.writeFile(path.join(vault,'refs.md'),refs);
  const script=path.resolve('scripts/migrate-academic-references.mjs');
  const run=(...args:string[])=>exec(process.execPath,[script,...args],{cwd:process.cwd()});
  const result=await run('--vault',vault,'--out',out);expect(JSON.parse(result.stdout)).toMatchObject({mode:'dry-run',changed:2,renames:1,issues:[]});
  expect(await fs.readFile(path.join(vault,'source.md'),'utf8')).toBe(file);
  const plan=path.join(out,'plan.json');await run('--apply-plan',plan);
  const actual=await fs.readFile(path.join(vault,'source.md'),'utf8');expect(actual).toContain('^proof-energy-balance');expect(actual).toContain('[one,two]\r\n');expect(actual.charCodeAt(0)).toBe(0xfeff);
  const links=await fs.readFile(path.join(vault,'refs.md'),'utf8');expect(links).toContain('[[^proof-energy-balance|Alias]] ![[^proof-energy-balance]]');expect(links).toContain('`[[^callout-energy-balance]]`');expect(links).toContain('[one|two]');
  expect(links).toContain('[[^range-pair]]');
  await run('--restore-plan',plan);expect(await fs.readFile(path.join(vault,'source.md'),'utf8')).toBe(file);expect(await fs.readFile(path.join(vault,'refs.md'),'utf8')).toBe(refs);
  await fs.writeFile(path.join(vault,'source.md'),file+'later edit');await expect(run('--apply-plan',plan)).rejects.toThrow();expect(await fs.readFile(path.join(vault,'source.md'),'utf8')).toBe(file+'later edit');
 }finally{await fs.rm(root,{recursive:true,force:true});}
});

it('blocks ambiguous pipe captions and unresolved typed references without touching the Vault',async()=>{
 const root=await fs.mkdtemp('/tmp/.agents/shale-reference-migration-'),vault=path.join(root,'vault'),out=path.join(root,'preview');
 try{
  await fs.mkdir(path.join(vault,'.shale/blocks'),{recursive:true});
  await fs.writeFile(path.join(vault,'.shale/blocks/blocks.jsonc'),'{"definitions":[{"names":["one"]}]}');
  const raw='[one|Unknown title]\n| A |\n|---|\n| B |\n\n[|~]\n| C |\n|---|\n| D |\n\n[[note.md#^eq-missing]]';
  await fs.writeFile(path.join(vault,'note.md'),raw);
  const script=path.resolve('scripts/migrate-academic-references.mjs');
  await exec(process.execPath,[script,'--vault',vault,'--out',out]);
  const plan=JSON.parse(await fs.readFile(path.join(out,'plan.json'),'utf8'));
  expect(plan.issues).toEqual(expect.arrayContaining([expect.stringContaining('ambiguous pipe marker'),expect.stringContaining('unresolved legacy reference')]));
  await expect(exec(process.execPath,[script,'--apply-plan',path.join(out,'plan.json')])).rejects.toThrow();
  expect(await fs.readFile(path.join(vault,'note.md'),'utf8')).toBe(raw);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
