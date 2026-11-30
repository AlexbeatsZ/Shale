import { parseTree, printParseErrorCode, type Node, type ParseError } from 'jsonc-parser';

export const CALLOUT_CONFIGURATION_FILE = 'callouts.jsonc';
export const CALLOUT_CONFIGURATION_PATH = '.shale/' + CALLOUT_CONFIGURATION_FILE;

export interface CalloutTypeDefinition { label?: string; color?: string; icon?: string }
export interface CalloutConfiguration { types: Record<string, CalloutTypeDefinition> }

/** Presentation defaults, not a whitelist of semantic types or reference IDs. */
export const BUILTIN_CALLOUT_SLOTS: Readonly<Record<string, string>> = {
  note: 'default', proof: 'proof', think: 'think', tactic: 'tactic',
  abstract: 'summary', summary: 'summary', tldr: 'summary', info: 'info', todo: 'todo', important: 'important',
  tip: 'tip', hint: 'tip', success: 'success', check: 'success', done: 'success',
  question: 'question', help: 'question', faq: 'question', warning: 'warning', caution: 'warning', attention: 'attention',
  failure: 'fail', fail: 'fail', missing: 'fail', danger: 'error', error: 'error', bug: 'bug', example: 'example', quote: 'quote', cite: 'quote',
};

export const normalizeCalloutType = (type: string) => type.trim().toLowerCase();
export function defaultCalloutLabel(type: string): string {
  const text = normalizeCalloutType(type).replace(/-/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}
export function calloutTypeDefinition(configuration: CalloutConfiguration, type: string): CalloutTypeDefinition & { label: string } {
  const key = normalizeCalloutType(type);
  const definition = Object.hasOwn(configuration.types, key) ? configuration.types[key] : undefined;
  return { ...definition, label: definition?.label ?? defaultCalloutLabel(key) };
}
export const emptyCalloutConfiguration = (): CalloutConfiguration => ({ types: {} });

/** Shared by the server/index consumers and renderer; no DOM or process-global registry. */
export function parseCalloutConfiguration(content: string): CalloutConfiguration {
  const errors: ParseError[] = [];
  const source = content.replace(/^\uFEFF/, ' ');
  const tree = parseTree(source, errors, { allowTrailingComma: true, disallowComments: false });
  const fail = (message: string, offset = 0): never => {
    throw new Error(`Callout 配置第 ${source.slice(0, offset).split('\n').length} 行：${message}`);
  };
  if (errors.length) fail(printParseErrorCode(errors[0].error), errors[0].offset);
  const object = (node: Node | undefined, allowed?: readonly string[]): [string, Node][] => {
    if (node?.type !== 'object') fail('应为对象', node?.offset);
    const seen = new Set<string>();
    return (node!.children ?? []).map(property => {
      const [name, value] = property.children!;
      if (seen.has(name.value)) fail(`重复字段 ${name.value}`, name.offset);
      if (allowed && !allowed.includes(name.value)) fail(`未知字段 ${name.value}`, name.offset);
      seen.add(name.value);
      return [name.value as string, value];
    });
  };
  const root = object(tree, ['types']);
  const types = root.find(([key]) => key === 'types')?.[1];
  if (!types) fail('缺少 types 对象');
  const definitions: [string, CalloutTypeDefinition][] = [];
  const keys = new Set<string>();
  for (const [raw, node] of object(types)) {
    const key = normalizeCalloutType(raw);
    if (!key || key.length > 160 || /[\s\[\]|\r\n]/u.test(key)) fail('类型键不能为空或包含空白、方括号、竖线', node.offset);
    if (keys.has(key)) fail(`类型键大小写重复 ${raw}`, node.offset);
    keys.add(key);
    const definition: CalloutTypeDefinition = {};
    for (const [field, value] of object(node, ['label', 'color', 'icon'])) {
      if (value.type !== 'string' || !value.value.trim() || value.value.length > (field === 'icon' ? 16384 : 512))
        fail(`${field} 应为非空字符串`, value.offset);
      definition[field as keyof CalloutTypeDefinition] = value.value;
    }
    definitions.push([key, definition]);
  }
  return { types: Object.fromEntries(definitions) };
}

/** Explicit creation only. Omitted color/icon preserve current theme and snippet styling. */
export function calloutConfigurationExample(): string {
  const types = [...Object.keys(BUILTIN_CALLOUT_SLOTS), 'definition', 'premise', 'conclusion'];
  return '// 修改后自动加载，无需重新编译。类型键对应 [!proof]，与显示标签分离。\n' +
    '// 每项可设置 label、color（CSS 颜色或 RGB 三元组）、icon（Lucide 名称或 SVG）。\n' +
    '// 例如 "proof": { "label": "Proof", "color": "34, 197, 94", "icon": "lucide-check-circle" }\n' +
    '// 省略 color/icon 时继续使用主题和 CSS 片段；可在 types 中添加自己的类型。\n' +
    JSON.stringify({ types: Object.fromEntries(types.map(type => [type, { label: defaultCalloutLabel(type) }])) }, null, 2) + '\n';
}
