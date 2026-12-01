import { mountHtmlAttachment } from '../lib/htmlAttachment';
import { useEffect, useRef, type ComponentProps } from 'react';
import { useStore } from '../lib/store';
import { workspaceContent } from '../lib/workspaceContent';
import { api } from '../lib/api';
import { AUDIO_EXT_RE, TEXT_EXT_RE, VIDEO_EXT_RE } from '../lib/media';
import Editor from './Editor';
import FolderView from './FolderView';
import SyncConflictPanel from './SyncConflictPanel';
import { useSyncConflict } from '../lib/syncConflicts';

interface WorkspaceFileProps {
  path: string;
  navigationId: string;
  tabId?: string;
  onReady?: ComponentProps<typeof Editor>['onReady'];
  active?: boolean;
}

/** Identical text-view retention in each strip; other viewers release work on hide. */
export function WorkspaceDocumentTab(props: WorkspaceFileProps) {
  const retained = useStore(state => workspaceContent(state.tree, props.path) === 'text');
  const opened = useRef(false);
  if (props.active) opened.current = true;
  return props.active || (retained && opened.current) ? <WorkspaceFile {...props} /> : null;
}

export default function WorkspaceFile({ path, navigationId, tabId, onReady, active }: WorkspaceFileProps) {
  const folder = useStore(state => workspaceContent(state.tree, path) === 'folder');
  const conflict = useSyncConflict(path);
  if (folder) return <FolderView path={path} navigationId={navigationId} />;
  // Text conflicts are reviewed inside the editor like MCP candidates; the rest use the file-level panel.
  if (conflict && !(conflict.action === 'modify' && conflict.localText !== null && TEXT_EXT_RE.test(path))) return <div className="sync-conflict-view">
    <SyncConflictPanel file={conflict} />
    {conflict.action !== 'add' && <div className="sync-conflict-content"><FileContent path={path} navigationId={navigationId} tabId={tabId} onReady={onReady} active={active} /></div>}
  </div>;
  return <FileContent path={path} navigationId={navigationId} tabId={tabId} onReady={onReady} active={active} />;
}

function FileContent({ path, navigationId, tabId, onReady, active }: ComponentProps<typeof WorkspaceFile>) {

  if (/\.html?$/i.test(path)) return <HtmlFile path={path} />;
  const image = /\.(png|jpe?g|gif|svg|webp)$/i.test(path);
  const video = VIDEO_EXT_RE.test(path);
  const audio = AUDIO_EXT_RE.test(path);
  if (image || video || audio) {
    return <div className="markdown-preview">
      <div className="preview-inner">
        {image ? <img src={api.rawUrl(path)} alt={path} />
          : video ? <video className="media-embed media-fileview" src={api.rawUrl(path)} controls preload="metadata" />
          : <audio className="media-embed media-fileview" src={api.rawUrl(path)} controls preload="metadata" />}
      </div>
    </div>;
  }
  return <Editor path={path} navigationId={navigationId} tabId={tabId} onReady={onReady} active={active} />;
}

function HtmlFile({ path }: { path: string }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => host.current ? mountHtmlAttachment(host.current, api.rawUrl(path), path, () => {}) : undefined, [path]);
  return <div className="html-file-view" ref={host} />;
}
