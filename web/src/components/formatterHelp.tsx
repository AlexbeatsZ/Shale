import { Fragment, type ReactNode } from 'react';

type Help = { text: string; content: ReactNode };
const cache = new Map<string, Help>();

function readHelp(node: Node): Help {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = node.textContent ?? '';
    return { text, content: text };
  }
  const element = node.nodeType === Node.ELEMENT_NODE ? node as Element : null;
  if (element?.localName === 'br') return { text: '\n', content: <br /> };
  if (element?.localName === 'script' || element?.localName === 'style') return { text: '', content: null };

  const parts = Array.from(node.childNodes, readHelp);
  const text = parts.map(part => part.text).join('');
  const content = parts.map((part, index) => <Fragment key={index}>{part.content}</Fragment>);
  if (element?.localName === 'b' || element?.localName === 'strong') return { text, content: <strong>{content}</strong> };
  if (element?.localName === 'code') return { text, content: <code>{content}</code> };
  if (element?.localName === 'a') {
    const href = element.getAttribute('href');
    if (href?.startsWith('https://')) return { text, content: <a href={href} target="_blank" rel="noreferrer">{content}</a> };
  }
  return { text, content };
}

/** Convert the bundled Linter locale's inline help once for both settings and search. */
export function formatterHelp(source: string): Help {
  if (!/[<&]/.test(source)) return { text: source, content: source };
  const cached = cache.get(source);
  if (cached) return cached;
  const template = document.createElement('template');
  template.innerHTML = source;
  const help = readHelp(template.content);
  cache.set(source, help);
  return help;
}
