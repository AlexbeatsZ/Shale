import { choosePageReference } from '../../components/PageReference';
import { pinLimit } from '../agentPins';
import type { PdfSession } from './session';
import { pagedSelection } from '../splitExcerpt';
import { fileManagerMenuItems } from '../revealInFileManager';
import { useStore } from '../store';

export function openPagedMenu(session: PdfSession, event: React.MouseEvent) {
  event.preventDefault(); event.stopPropagation();
  const page = Number((event.target as Element).closest<HTMLElement>('[data-pdf-page]')?.dataset.pdfPage) || session.getSnapshot().currentPage;
  const selection = pagedSelection(event.target as Element);
  const selectedText = (selection?.text.trim() ?? '').slice(0, pinLimit);
  const askFloating = selectedText && window.shaleDesktop?.agent ? [{
    id: 'pdf:ask-agent-floating',
    label: '在浮窗中问 Agent',
    icon: 'sparkles',
    onClick: () => {
      const label = `${session.path.split('/').pop() ?? session.path} · 第 ${page} 页`;
      void useStore.getState().openFloatingAgent({
        pin: { path: session.path, label, text: selectedText, selection: true, version: 0 },
        anchor: { x: event.clientX, y: event.clientY },
      }).catch(error => useStore.getState().notify(String(error)));
    },
  }] : [];
  useStore.getState().openContextMenu({
    x: event.clientX, y: event.clientY,
    context: { kind: 'paged', source: 'reading', paths: [session.path], selection: { text: selection?.text ?? '' } },
    items: [
      ...askFloating,
      ...selection?.items ?? [],
      { id: 'pdf:reference', label: '引用页面', disabled: session.getSnapshot().status !== 'ready', onClick: () => choosePageReference(session, page) },
      { id: 'pdf:toggle-dark', label: `${session.label} 反色`, checked: session.getSnapshot().dark, onClick: session.toggleDark },
      ...fileManagerMenuItems(session.path, false, useStore.getState().notify),
    ],
  });
}
