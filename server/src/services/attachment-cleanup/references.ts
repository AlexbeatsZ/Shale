import { relative as relativePath, isAbsolute, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeMarkdown, blockContainers, extractMetadata, parseYamlSource, stripQuotePrefix } from '@shale/markdown-core';
import type { CleanupIssue } from './types.js';
import { collectMarkupReferences, collectCssReferences } from './markup.js';
import { collectSandboxReferences } from './sandbox.js';

export interface Reference { target: string; relative: boolean }
export interface ReferenceCollection { references: Reference[]; issues: CleanupIssue[]; protectedExtensions?: string[] }

/** Use the shared target resolver later; this layer only decodes source syntax. */
export function collectReferences(path: string, raw: string, options: { literalData?: boolean; vaultRoot?: string } = {}): ReferenceCollection {
  const references: Reference[] = [], issues: CleanupIssue[] = [], protectedExtensions = new Set<string>();
  const fail = (code: string, message: string) => issues.push({ path, code, message,
    blocking: !(options.literalData && ['css-syntax', 'css-escape', 'srcset-syntax', 'srcset'].includes(code)) });
  const add = (value: string, relative = false, wiki = false) => {
    let target = value.trim().replace(/^<([\s\S]*)>$/, '$1');
    if (wiki) target = target.split(/(?<!\\)\|/, 1)[0];
    // The editor also opens file URLs. Keep explicit links into this Vault.
    if (options.vaultRoot && /^file:/i.test(target)) {
      let local: string;
      try { local = relativePath(options.vaultRoot, fileURLToPath(target)); } catch { return; }
      if (isAbsolute(local) || local.startsWith('..' + sep) || local === '..' || !local) return;
      references.push({ target: local.split(sep).map(encodeURIComponent).join('/'), relative: false });
      return;
    }
    if (!target || /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(target)) return;
    if (/\$\{|<%|\{\{/.test(target)) {
      const ext = target.match(/\.([a-z\d]{1,12})(?:[?#][^}]*)?$/i)?.[1].toLowerCase();
      if (ext) {
        protectedExtensions.add(ext);
        issues.push({ path, code: 'dynamic-extension', message: '动态目标无法确定，已保护全部 .' + ext + ' 附件', blocking: false });
      } else fail('dynamic-target', '动态附件目标无法界定保护范围：' + target.slice(0, 120));
      return;
    }
    // Escape punctuation before splitting URL fragments, so literal # and | survive.
    target = target.replace(/\\([!"#$%&'()*+,\-./:;<=>?@[\]\\^_`{|}~ ])/g,
      (_, char: string) => encodeURIComponent(char));
    if (!target || target.startsWith('#')) return;
    target = target.split(/[?#]/, 1)[0];
    try { target = decodeURIComponent(target); }
    catch { fail('encoding', '链接包含无法判定的 URL 编码：' + target.slice(0, 120)); return; }
    if (!target) return;
    // Encode structural characters for parseLinkTarget, which runs before URI decoding.
    target = target.split('/').map((part) => encodeURIComponent(part)).join('/');
    references.push({ target, relative });
  };
  const textTargets = (text: string) => {
    // Include examples/comments/code as positive evidence too: false protection is safe.
    for (const m of text.matchAll(/!?\[\[([^\]\n]+)\]\]/g)) add(m[1], false, true);
    const texMedia = [...text.matchAll(/\\(includegraphics|includepdf)(?:\[[^\]]*\])?\{([^{}]+)\}/g)];
    const protectTexMedia = () => {
      for (const ext of ['png', 'jpg', 'jpeg', 'pdf', 'svg', 'eps', 'bmp', 'gif', 'tif', 'tiff', 'webp', 'avif', 'heic']) protectedExtensions.add(ext);
      issues.push({ path, code: 'tex-media-scope', message: 'TeX 图像搜索目录或动态宏无法确定具体文件，已保护全部图像/PDF类型', blocking: false });
    };
    if (/\\graphicspath\b/.test(text) || (text.match(/\\(?:includegraphics|includepdf)\b/g)?.length ?? 0) !== texMedia.length) protectTexMedia();
    for (const m of texMedia) {
      // TeX also permits extensionless image names. Resolve each supported suffix
      // through the same catalog later, rather than inventing a second resolver.
      if (/\\|#/.test(m[2])) { protectTexMedia(); continue; }
      if (/\.[^/]+$/.test(m[2])) add(m[2], true);
      else for (const ext of ['png', 'jpg', 'jpeg', 'pdf', 'svg', 'eps']) add(m[2] + '.' + ext, true);
    }
    // SVG/HTML are markup, not Markdown: Lezer would read prefixed element names such as <ns0:defs> or <rdf:RDF> as
    // autolinks. Their real references are the attributes and url()
    // forms scanned below.
    const markupFile = /\.(?:svg|html?)$/i.test(path);
    let markup = text;
    if (!markupFile && !/\.css$/i.test(path)) {
      const model = analyzeMarkdown(text, path);
      for (const target of extractMetadata(model).links) add(target);
      for (const node of model.nodes) if (node.name === 'URL') add(text.slice(node.from, node.to), true);
      // The renderer's opaque chart sandbox cannot load Vault resources. Its
      // renderMarkdown bridge can, so that capability (or lexical eval/arguments)
      // remains an explicit blocker. Do not mistake bundled player strings for HTML.
      const blocks = blockContainers(model).filter(block => block.kind === 'code');
      for (const block of blocks) {
        const language = block.language.toLowerCase();
        const lines = text.slice(block.from, block.to).split('\n').map(line => stripQuotePrefix(line, block.depth));
        const opening = lines[0].match(/^\s*(`{3,}|~{3,})/), closing = lines.at(-1)?.match(/^\s*(`+|~+)(?:\s+\^[\w-]+)?\s*$/);
        const terminated = block.closed || Boolean(opening && closing && opening[1][0] === closing[1][0] && closing[1].length >= opening[1].length);
        const body = terminated ? block.body : lines.slice(1).join('\n');
        if (!terminated && ['js-widget', 'javascript-widget', 'html', 'svg', 'css'].includes(language))
          fail('source-syntax', '交互内容或资源代码块尚未闭合，无法完整确认引用');
        if (['js-widget', 'javascript-widget', 'js', 'javascript'].includes(language)) {
          const executable = language.endsWith('-widget') || /^\s*\/\/\s*@(?:shale|obsidian)-js\b/.test(body);
          if (executable) {
            if (!terminated && !language.endsWith('-widget')) fail('source-syntax', '交互脚本代码块尚未闭合，无法完整确认引用');
            collectSandboxReferences(body, add, fail, textTargets);
          }
        } else if (language === 'css') collectCssReferences(body, add, fail);
        else if (language === 'html' || language === 'svg') collectMarkupReferences(body, false, add, fail);
        else collectMarkupReferences(body, false, add, (code, message) => {
          if (code !== 'dynamic-reference') fail(code, message);
        });
      }
      // Feed actual Markdown HTML spans to an HTML parser. Feeding prose/TeX
      // (e.g. t_r<t) as HTML can swallow later references into a bogus tag.
      const spans = [...model.htmlBlocks, ...model.html].sort((a, b) => a.from - b.from);
      let end = 0;
      markup = spans.filter(span => {
        if (span.from < end) return false;
        end = span.to; return true;
      }).map(span => text.slice(span.from, span.to)).join('\n');
    }
    if (/\.css$/i.test(path)) collectCssReferences(text, add, fail);
    else collectMarkupReferences(markup, /\.html?$/i.test(path), add, options.literalData ? (code, message) => {
      if (code !== 'dynamic-reference') fail(code, message);
    } : fail);

  };
  const strings = (value: unknown, depth = 0) => {
    if (depth > 80) throw new Error('结构嵌套过深');
    if (typeof value === 'string') {
      textTargets(value);
      // JSON/YAML strings may store a CSS declaration without a <style> wrapper.
      if (/\b(?:url|image-set|-webkit-image-set)\s*\(|@import\s/i.test(value)) collectCssReferences(value, add, fail);
      // Plain string properties may be paths with spaces; overprotection is intentional.
      if (/\.[\p{L}\p{N}]{1,12}(?:[?#].*)?$/u.test(value.trim())) add(value);
    } else if (Array.isArray(value)) for (const item of value) strings(item, depth + 1);
    else if (value && typeof value === 'object') for (const [key, item] of Object.entries(value)) {
      strings(key, depth + 1); strings(item, depth + 1);
    }
  };
  try {
    const text = raw.replace(/^\ufeff/, '').replace(/\r\n|\r/g, '\n');
    const ext = path.split('.').at(-1)?.toLowerCase();
    if (ext === 'canvas' || ext === 'json') {
      const data: unknown = JSON.parse(text);
      if (ext === 'canvas') {
        const canvas = data as { nodes?: unknown[]; edges?: unknown[] };
        if (!canvas || !Array.isArray(canvas.nodes) || !Array.isArray(canvas.edges)) throw new Error('Canvas nodes/edges 无效');
        for (const node of canvas.nodes) {
          const n = node as Record<string, unknown>;
          if (!n || !['text', 'file', 'link', 'group'].includes(String(n.type))) throw new Error('未知 Canvas 节点');
          if (n.type === 'file') {
            if (typeof n.file !== 'string') throw new Error('Canvas file 路径无效');
            add(n.file);
          }
          if (n.type === 'text' && typeof n.text !== 'string') throw new Error('Canvas text 无效');
        }
      }
      strings(data);
    } else if (ext === 'yaml' || ext === 'yml' || ext === 'base') {
      const document = parseYamlSource(text);
      if (document.errors.length || document.warnings.length) throw new Error('YAML 无效或包含未知标签');
      strings(document.toJS({ maxAliasCount: 100 }));
    } else {
      textTargets(text);
      if (/^---\s*\n/.test(text)) {
        const fm = text.match(/^---[ \t]*\n([\s\S]*?)\n(?:---|\.\.\.)[ \t]*(?:\n|$)/);
        if (!fm) throw new Error('frontmatter 缺少结束标记');
        const document = parseYamlSource(fm[1]);
        if (document.errors.length || document.warnings.length) throw new Error('frontmatter 无效或包含未知标签');
        strings(document.toJS({ maxAliasCount: 100 }));
      }
    }
  } catch (error) { fail('parse', '引用解析不完整：' + String(error)); }
  return { references, issues, protectedExtensions: [...protectedExtensions] };
}
