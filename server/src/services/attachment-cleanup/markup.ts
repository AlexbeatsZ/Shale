import { parse, parseFragment, type DefaultTreeAdapterMap } from 'parse5';
import valueParser from 'postcss-value-parser';

type Add = (target: string, relative?: boolean) => void;
type Fail = (code: string, message: string) => void;

/** CSS tokens, rather than JS identifiers or quoted content that happens to say url/image. */
export function collectCssReferences(source: string, add: Add, fail: Fail): void {
  const parsed = valueParser(source);
  const decode = (value: string) => value.replace(/\\(?:([\da-f]{1,6})\s?|\r?\n|(.))/gi,
    (_, hex: string | undefined, char: string | undefined) => {
      if (!hex) return char ?? '';
      const point = parseInt(hex, 16);
      return point && point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff) ? String.fromCodePoint(point) : '\ufffd';
    });
  const target = (value: string) => add(decode(value), true);
  parsed.walk((node, index, nodes) => {
    if ('unclosed' in node && node.unclosed) fail('css-syntax', '存在无法完整解析的 CSS 资源表达式');
    if (node.type === 'word' && node.value.toLowerCase() === '@import') {
      const next = nodes.slice(index + 1).find(item => item.type !== 'space' && item.type !== 'comment');
      if (next?.type === 'string') target(next.value);
      else if (next?.type !== 'function' || next.value.toLowerCase() !== 'url')
        fail('css-syntax', '存在无法完整解析的 CSS import');
    }
    if (node.type !== 'function') return;
    const name = decode(node.value).toLowerCase();
    if (name === 'url') {
      const parts = node.nodes.filter(item => item.type !== 'space' && item.type !== 'comment');
      if (parts.length === 1 && (parts[0].type === 'string' || parts[0].type === 'word') && !/^(?:var|attr)\s*\(/i.test(parts[0].value))
        target(parts[0].value);
      else if (parts.length) fail('dynamic-css', 'CSS 资源由变量或未知表达式生成，无法界定依赖');
    } else if (name === 'image-set' || name === '-webkit-image-set') {
      // image-set permits both direct strings and url() candidates. Nested url()
      // is visited normally; type("image/avif") is not a resource target.
      for (const part of node.nodes) if (part.type === 'string') target(part.value);
      if (node.nodes.some(part => part.type === 'function' && !['url', 'type'].includes(part.value.toLowerCase())))
        fail('dynamic-css', 'CSS image-set 含动态资源，无法界定依赖');
    } else if (name === 'attr' && /\burl\b/i.test(valueParser.stringify(node.nodes)))
      fail('dynamic-css', 'CSS 资源由属性生成，无法界定依赖');
    else if (name === 'image' || name === '-webkit-image')
      fail('css-syntax', '存在无法完整解析的 CSS 资源表达式');
  });
}

/** A portable file may declare an offline policy in any valid attribute/order spelling. */
function offlinePolicy(content: string): boolean {
  const directives = new Map<string, string[]>();
  for (const declaration of content.split(';')) {
    const [name, ...values] = declaration.trim().toLowerCase().split(/\s+/);
    if (name && !directives.has(name)) directives.set(name, values); // CSP uses the first occurrence.
  }
  const none = (name: string) => directives.get(name)?.join(' ') === "'none'";
  if (!none('default-src') || !none('base-uri') || !none('form-action')) return false;
  for (const name of ['connect-src', 'frame-src', 'child-src', 'object-src', 'media-src', 'manifest-src'])
    if (directives.has(name) && !none(name)) return false;
  const allowed = new Set(["'none'", "'unsafe-inline'", "'unsafe-eval'", 'data:', 'blob:']);
  for (const name of ['script-src', 'script-src-elem', 'script-src-attr', 'style-src', 'style-src-elem', 'style-src-attr', 'img-src', 'font-src', 'worker-src'])
    if (directives.get(name)?.some(value => !allowed.has(value))) return false;
  return true;
}

export function collectMarkupReferences(source: string, htmlFile: boolean, add: Add, fail: Fail): void {
  const errors: string[] = [];
  const options = { sourceCodeLocationInfo: true, onParseError: (error: { code: string }) => { errors.push(error.code); } };
  const root = htmlFile ? parse(source, options) : parseFragment(source, options);
  // Truncated resource markup cannot silently become an empty dependency set.
  if (errors.some(code => /^(?:eof-in-(?:tag|script|comment)|end-tag-with-attributes|duplicate-attribute)/.test(code)))
    fail('html-syntax', 'HTML 资源标记不完整或含重复属性');
  const elements: DefaultTreeAdapterMap['element'][] = [];
  const queue: DefaultTreeAdapterMap['node'][] = [root];
  for (let index = 0; index < queue.length; index++) {
    const node = queue[index];
    if ('tagName' in node) elements.push(node);
    if ('childNodes' in node) queue.push(...node.childNodes);
    if ('content' in node) queue.push(node.content);
  }
  const csp = htmlFile ? elements.filter(node => node.tagName === 'meta' && node.parentNode && 'tagName' in node.parentNode && node.parentNode.tagName === 'head')
    .find(node => node.attrs.some(attr => attr.name === 'http-equiv' && attr.value.toLowerCase() === 'content-security-policy') &&
      offlinePolicy(node.attrs.find(attr => attr.name === 'content')?.value ?? '')) : undefined;
  const policyEnd = csp?.sourceCodeLocation?.endOffset;
  const offline = policyEnd !== undefined && !elements.some(node => ['script', 'base'].includes(node.tagName) &&
    (node.sourceCodeLocation?.startOffset ?? Infinity) < policyEnd);
  for (const node of elements) {
    const attrs = new Map(node.attrs.map(attr => [attr.prefix ? attr.prefix + ':' + attr.name : attr.name, attr.value]));
    for (const name of ['src', 'href', 'poster', 'data', 'xlink:href', 'data-src', 'data-href']) {
      const value = attrs.get(name); if (value !== undefined) add(value, true);
    }
    if (attrs.has('srcdoc')) collectMarkupReferences(attrs.get('srcdoc')!, false, add, fail);
    const srcset = attrs.get('srcset');
    if (srcset !== undefined) {
      if (/data:|\([^)]*,|\\/i.test(srcset)) fail('srcset', '复杂 srcset 无法完整判定');
      else for (const candidate of srcset.split(',')) add(candidate.trim().split(/\s+/)[0], true);
    }
    if (attrs.has('style')) collectCssReferences(attrs.get('style')!, add, fail);
    // SVG presentation attributes can contain CSS paint references as well.
    for (const name of ['fill', 'stroke', 'filter', 'clip-path', 'mask', 'cursor', 'marker-start', 'marker-mid', 'marker-end'])
      if (attrs.has(name)) collectCssReferences(attrs.get(name)!, add, fail);
    if (node.tagName === 'style') collectCssReferences(node.childNodes.filter(child => child.nodeName === '#text')
      .map(child => 'value' in child ? child.value : '').join(''), add, fail);
    const scriptType = (attrs.get('type') ?? '').trim().split(';')[0].toLowerCase();
    const executableScript = node.tagName === 'script' && (!scriptType ||
      /^(?:module|(?:text|application)\/(?:x-)?(?:java|ecma)script|text\/(?:javascript1\.[0-5]|jscript|livescript))$/.test(scriptType));
    if (!offline && (executableScript || node.tagName === 'base' || [...attrs.keys()].some(name => /^on[a-z]+$/i.test(name))))
      fail('dynamic-reference', '存在动态脚本、查询或 HTML base，无法证明附件未被间接引用');
  }
}
