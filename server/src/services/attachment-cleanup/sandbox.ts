import { parse } from '@babel/parser';

type Node = Record<string, unknown>;
const asNode = (value: unknown): Node | undefined => value && typeof value === 'object' ? value as Node : undefined;

/** Resolve only immutable literal strings and a non-escaping for-of literal
 * label table. No calls, getters, substitutions or user code are evaluated. */
function literalMarkdown(value: unknown, entries: { node: Node; parent?: Node }[]): string[] | undefined {
  const expression = asNode(value);
  if (!expression) return;
  if (expression.type === 'StringLiteral') return [String(expression.value)];
  const rawTag = asNode(expression.tag), rawObject = asNode(rawTag?.object), rawProperty = asNode(rawTag?.property);
  const template = expression.type === 'TemplateLiteral' ? expression : expression.type === 'TaggedTemplateExpression' &&
    rawTag?.type === 'MemberExpression' && !rawTag.computed && rawObject?.name === 'String' && rawProperty?.name === 'raw' ? asNode(expression.quasi) : undefined;
  if (template && (template.expressions as unknown[]).length === 0) {
    // A local String binding could supply arbitrary code in place of String.raw.
    if (expression.type === 'TaggedTemplateExpression' && entries.some(({ node, parent }) => node.type === 'Identifier' && node.name === 'String' &&
      !(parent?.type === 'MemberExpression' && !parent.computed && parent.object === node && asNode(parent.property)?.name === 'raw' &&
        entries.find(entry => entry.node === parent)?.parent?.type === 'TaggedTemplateExpression'))) return;
    const quasi = asNode((template.quasis as unknown[])[0]);
    const text = asNode(quasi?.value)?.[expression.type === 'TaggedTemplateExpression' ? 'raw' : 'cooked'];
    return typeof text === 'string' ? [text] : undefined;
  }
  if (expression.type !== 'MemberExpression' || expression.computed) return;
  const object = asNode(expression.object), property = asNode(expression.property);
  if (object?.type !== 'Identifier' || property?.type !== 'Identifier') return;
  const loopEntry = entries.find(({ node }) => node.type === 'ForOfStatement' &&
    asNode((asNode(node.left)?.declarations as unknown[] | undefined)?.[0]) &&
    asNode(asNode((asNode(node.left)?.declarations as unknown[])[0])?.id)?.name === object.name);
  const loop = loopEntry?.node, declaration = asNode((asNode(loop?.left)?.declarations as unknown[] | undefined)?.[0]);
  const labelId = asNode(declaration?.id), tableId = asNode(loop?.right);
  if (!loop || asNode(loop.left)?.kind !== 'const' || tableId?.type !== 'Identifier' || !labelId) return;
  if (typeof expression.start !== 'number' || typeof expression.end !== 'number' ||
    expression.start < Number(asNode(loop.body)?.start) || expression.end > Number(asNode(loop.body)?.end)) return;
  const tableEntry = entries.find(({ node, parent }) => node.type === 'VariableDeclarator' && asNode(node.id)?.name === tableId.name && parent?.kind === 'const');
  const tableDeclaration = tableEntry?.node, array = asNode(tableDeclaration?.init);
  if (array?.type !== 'ArrayExpression') return;
  for (const { node, parent } of entries) {
    if (node.type !== 'Identifier') continue;
    if (node.name === tableId.name && node !== tableDeclaration?.id && node !== tableId) return;
    if (node.name !== labelId.name || node === labelId) continue;
    if (parent?.type !== 'MemberExpression' || parent.object !== node) return;
    const enclosing = entries.find(entry => entry.node === parent)?.parent;
    if (!enclosing || enclosing.type === 'AssignmentExpression' && enclosing.left === parent ||
      ['ArrayPattern', 'ObjectProperty', 'AssignmentPattern', 'UpdateExpression', 'UnaryExpression', 'TaggedTemplateExpression', 'MemberExpression'].includes(String(enclosing.type)) ||
      ['CallExpression', 'OptionalCallExpression', 'NewExpression'].includes(String(enclosing.type)) && enclosing.callee === parent) return;
  }
  const strings: string[] = [];
  for (const item of array.elements as unknown[]) {
    const record = asNode(item);
    if (record?.type !== 'ObjectExpression') return;
    const properties = (record.properties as unknown[]).map(asNode);
    if (properties.some(prop => prop?.type !== 'ObjectProperty' || prop.computed || prop.method)) return;
    const selected = properties.filter(prop => asNode(prop?.key)?.name === property.name || asNode(prop?.key)?.value === property.name);
    if (selected.length !== 1) return;
    const values = literalMarkdown(selected[0]?.value, entries);
    if (!values) return;
    strings.push(...values);
  }
  return strings;
}

/** Inspect syntax without executing any user code, including embedded player strings. */
export function collectSandboxReferences(source: string, add: (target: string, relative?: boolean) => void,
  fail: (code: string, message: string) => void, markdown: (source: string) => void): void {
  try {
    const ast = parse(source, { sourceType: 'script', strictMode: true, allowAwaitOutsideFunction: true, allowReturnOutsideFunction: true });
    const queue: { node: Node; parent?: Node; ownArguments: boolean }[] = [{ node: ast as unknown as Node, ownArguments: false }];
    for (let index = 0; index < queue.length; index++) {
      const { node, ownArguments } = queue[index];
      const nested = ownArguments || ['FunctionDeclaration', 'FunctionExpression', 'ObjectMethod', 'ClassMethod', 'ClassPrivateMethod'].includes(String(node.type));
      for (const [key, child] of Object.entries(node)) {
        if (['loc', 'start', 'end', 'extra', 'comments', 'tokens', 'errors'].includes(key)) continue;
        const children = Array.isArray(child) ? child : [child];
        for (const value of children) { const item = asNode(value); if (item) queue.push({ node: item, parent: node, ownArguments: nested }); }
      }
    }
    for (const { node, parent, ownArguments } of queue) {
      // These are the sandbox's only route to new host-rendered Markdown, or
      // ways of obtaining its lexical parameter without spelling that name.
      if (node.type === 'Identifier' && node.name === 'renderMarkdown') {
        const strings = parent?.type === 'CallExpression' && parent.callee === node ? literalMarkdown((parent.arguments as unknown[])[0], queue) : undefined;
        if (strings) strings.forEach(markdown);
        else fail('dynamic-reference', '交互脚本可能动态生成本地 Markdown 引用，无法界定附件依赖');
      } else if (node.type === 'Identifier' && (node.name === 'eval' || node.name === 'arguments' && !ownArguments))
        fail('dynamic-reference', '交互脚本可能动态生成本地 Markdown 引用，无法界定附件依赖');
      if (node.type === 'StringLiteral' && typeof node.value === 'string' &&
        /^[^\n\r<>"']+\.(?:avif|bmp|gif|jpe?g|png|svg|webp|ico|tiff?|heic|html?)(?:[?#][^\n]*)?$/i.test(node.value) &&
        !/\$\{|<%|\{\{/.test(node.value)) add(node.value, true);
    }
  } catch {
    fail('script-syntax', '交互脚本无法完整解析，无法确认附件依赖');
  }
}
