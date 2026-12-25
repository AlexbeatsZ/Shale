import { Facet } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import type { MenuContext } from './configuredMenus/types';
import type { ContentTarget, DocumentSession, EquationContext, FragmentRange, MarkdownModel } from '@shale/markdown-core';
import type { LinkIntent, NavigationLocation } from './fragmentNavigation';

export interface RenderMenuItem {
  id?: string; label: string; icon?: string; disabled?: boolean; checked?: boolean;
  section?: string; group?: string; onClick?: (event?: MouseEvent) => void;
  submenu?: RenderMenuItem[]; separator?: boolean;
}
export interface PropertySuggestion { key: string; type: string; count: number }
export interface FragmentController {
  update: (next: {
    source: string;
    sourceFrom?: number;
    equations?: EquationContext;
    mathSource?: { model: MarkdownModel; from: number };
  }) => void;
}
export interface FragmentOptions {
  answerPreview?: boolean;
  edit?: FragmentEditBinding;
  id: string; mode?: 'live' | 'reading'; sourceFrom?: number; autoFocus?: boolean;
  context?: RenderContext; onCommit?: (source: string) => void;
  onReady?: () => void;
  onController?: (controller: FragmentController) => void;
  onError?: (error: Error) => void;
  equations?: EquationContext;
  /** Re-applies host instance numbers to contexts the fragment recomputes while editing. */
  projectEquations?: (context: EquationContext) => EquationContext;
  mathSource?: { model: MarkdownModel; from: number };
}
export interface FragmentEditBinding {
  session: DocumentSession;
  resolveRange: (model: MarkdownModel) => FragmentRange | null;
}
export interface EmbeddedNote {
  edit?: FragmentEditBinding;
  path: string; context: RenderContext;
  read: () => { source: string; from: number; equations?: EquationContext; mathSource?: { model: MarkdownModel; from: number } } | null;
  subscribe: (listener: () => void) => () => void;
}

/** Services are scoped to a view's source document and capability boundary. */
export interface RenderContext {
  sourcePath: string;
  /** Generated pages have a real file-manager target distinct from their session. */
  fileManagerTarget?: { path: string; folder: boolean };
  renameTitle?: (title: string) => Promise<void>;
  /** Full-source semantic snapshot, optionally projected into a fragment. */
  equations?: EquationContext;
  mathSource?: { model: MarkdownModel; from: number };
  sourceFragment?: boolean;
  /** Top-level answer controls only. Previews have no persistent identity. */
  answerMode?: 'saved' | 'preview';
  previewTarget?: (target: string) => Promise<(ContentTarget & { sourcePath: string }) | undefined>;
  openLink: (target: string, intent?: LinkIntent) => void;
  agentPageId?: string;
  localImage?: (path: string) => Promise<string>;
  localDocument?: (path: string) => Promise<{ path: string; data: Uint8Array }>;
  openLocalFile?: (path: string) => Promise<void>;
  importLocalFile?: (path: string) => Promise<string | undefined>;
  navigationId?: string;
  recordNavigation?: (before: NavigationLocation, after: NavigationLocation) => void;
  /** A footnote body preview/footer must not recursively append another footer. */
  footnoteBody?: boolean;
  openMenu: (menu: { x: number; y: number; items: RenderMenuItem[]; context?: MenuContext }) => void;
  tagMenu?: (tag: string, event: MouseEvent, source: string) => void;
  openTag?: (tag: string, toSide: boolean) => void;
  tagHover?: (tag: string, event: MouseEvent) => void;
  tagLeave?: () => void;
  rawUrl: (target: string) => string;
  files: () => string[];
  tags: () => Promise<string[]>;
  properties: () => Promise<PropertySuggestion[]>;
  propertyTypes: () => Record<string, string>;
  setPropertyType: (key: string, type: string) => Promise<Record<string, string>>;
  renderEmbed: (target: string, signal: AbortSignal) => Promise<EmbeddedNote | null>;
  embedTrail?: readonly string[];
  allowHtmlExecution?: boolean;
  /** Only a read-only answer itself can preview its own closed HTML fences. */
  agentHtmlPreview?: boolean;
  /** Private-note scripted rendering; note charts execute in isolated frames. */
  allowScriptExecution?: boolean;
  /** Vault-owned block styles/definitions; absent from public-share contexts. */
  allowBlockEffects?: boolean;
  allowPlugins?: boolean;
  bindEditor?: (view: EditorView, commands: { undo: () => boolean; redo: () => boolean }) => () => void;
  mountFragment?: (host: HTMLElement, source: string, options: FragmentOptions) => () => void;
  reportError?: (message: string) => void;
}

const emptyContext: RenderContext = {
  sourcePath: '', openLink: () => {}, openMenu: () => {}, rawUrl: (target) => target,
  files: () => [], tags: async () => [], properties: async () => [],
  propertyTypes: () => ({}), setPropertyType: async () => ({}), renderEmbed: async () => null,
};
export const renderContext = Facet.define<RenderContext, RenderContext>({
  combine: (values) => values[0] ?? emptyContext,
});

export const contextOf = (view: EditorView): RenderContext => view.state.facet(renderContext);

/** Print and generated Markdown must not regain execution through nested embeds. */
export function nonExecutingContext(context: RenderContext): RenderContext {
  return { ...context, answerMode: undefined, previewTarget: undefined, bindEditor: undefined, allowScriptExecution: false, allowPlugins: false, allowHtmlExecution: false, agentHtmlPreview: false,
    renderEmbed: async (target, signal) => {
      const note = await context.renderEmbed(target, signal);
      return note ? { get path() { return note.path; }, get context() { return nonExecutingContext(note.context); },
        read: note.read, subscribe: note.subscribe } : null;
    },
  };
}
