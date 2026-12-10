import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { NAV_GROUPS, SECTION_LABELS, SECTION_SOURCES, SETTINGS_INDEX, UNINDEXED_ROWS, searchSettings, type SettingsSection } from './settingsCatalog';

const directory = path.dirname(fileURLToPath(import.meta.url));
const source = (file: string) => readFileSync(path.join(directory, file), 'utf8');
const sections = Object.keys(SECTION_SOURCES) as SettingsSection[];
const files = [...new Set(Object.values(SECTION_SOURCES).flat())];
const quoted = (text: string, name: string) => [`'${name}'`, `"${name}"`, `>${name}<`].some(form => text.includes(form));
/** Literal `name="…"` (with an optional literal `desc="…"`) on rows, plus the `checkbox('…')` row helper. */
function literalRows(text: string) {
  const rows: { name: string; desc?: string }[] = [];
  for (const match of text.matchAll(/<(?:Row|SettingRow|ConfigurationFile)\s[^>]*?\bname="([^"]+)"(?:\s+desc="([^"]*)")?/g)) rows.push({ name: match[1], desc: match[2] });
  for (const match of text.matchAll(/\bcheckbox\('([^']+)'/g)) rows.push({ name: match[1] });
  return rows;
}

describe('settings catalog', () => {
  it('lists every section once in navigation, with About last', () => {
    const order = NAV_GROUPS.flatMap(group => group.sections);
    expect(new Set(order).size).toBe(order.length);
    expect([...order].sort()).toEqual([...sections].sort());
    expect(order.at(-1)).toBe('about');
  });

  it('indexes only rows that still exist in their page source', () => {
    for (const entry of SETTINGS_INDEX) {
      const text = SECTION_SOURCES[entry.section].map(source).join('\n');
      expect(quoted(text, entry.name), `${SECTION_LABELS[entry.section]} › ${entry.name}`).toBe(true);
    }
  });

  it('indexes every literal row, keeping literal descriptions identical', () => {
    for (const file of files) {
      const owners = sections.filter(section => SECTION_SOURCES[section].includes(file));
      for (const row of literalRows(source(file))) {
        if (UNINDEXED_ROWS.has(row.name)) continue;
        const entry = SETTINGS_INDEX.find(item => owners.includes(item.section) && (item.name === row.name || item.alt?.includes(row.name)));
        expect(entry, `${file}: ${row.name} is missing from SETTINGS_INDEX`).toBeDefined();
        if (row.desc !== undefined && entry!.name === row.name) expect(entry!.desc, `${file}: ${row.name}`).toBe(row.desc);
      }
    }
  });

  it('finds rows by name, description and keyword; every term must match', () => {
    const names = (query: string) => searchSettings(query, SETTINGS_INDEX).map(result => result.entry.name);
    expect(names('跟随系统')).toContain('基础颜色');
    expect(names('深色模式')).toContain('基础颜色');
    expect(names('附件')[0]).toMatch(/附件/);
    expect(names('git 分支')).toEqual(['分支']);
    expect(names('不存在的设置项')).toEqual([]);
    expect(names('   ')).toEqual([]);
  });
});
