declare module 'codemirror' {
  const CodeMirror: any;
  export default CodeMirror;
}
declare module 'codemirror/mode/javascript/javascript';
declare module 'turndown' {
  export default class TurndownService {
    constructor(options?: { headingStyle?: 'atx' | 'setext'; codeBlockStyle?: 'fenced' | 'indented'; bulletListMarker?: '-' | '+' | '*' });
    turndown(html: string | Element): string;
  }
}
