import { clipboard, Menu, type ContextMenuParams, type MenuItemConstructorOptions, type WebContents } from 'electron';
import { performNativeEdit, type NativeEditAction } from './editShortcuts';

/** A menu belongs to the attached guest, including its selection and edit history. */
export function webViewerMenu(guest: WebContents, params: ContextMenuParams,
  openTab: (url: string) => void, allowed: (url: string) => unknown,
  excerpt?: { label: string; run: () => void }): Menu {
  const items: MenuItemConstructorOptions[] = [];
  const add = (label: string, click: () => void, enabled = true) => items.push({ label, enabled, accelerator: '',
    click: () => { if (!guest.isDestroyed()) click(); } });
  const separator = () => { if (items.length && items.at(-1)?.type !== 'separator') items.push({ type: 'separator' }); };
  const edit = (label: string, action: NativeEditAction, enabled: boolean) =>
    add(label, () => performNativeEdit(guest, action), enabled);

  if (params.linkURL && allowed(params.linkURL)) {
    add('在新标签页打开链接', () => openTab(params.linkURL));
    add('复制链接地址', () => clipboard.writeText(params.linkURL));
    separator();
  }
  if (params.mediaType === 'image') {
    add('复制图片', () => guest.copyImageAt(params.x, params.y), params.hasImageContents);
    if (params.srcURL) add('复制图片地址', () => clipboard.writeText(params.srcURL));
    separator();
  }
  if (params.isEditable) {
    edit('撤销', 'undo', params.editFlags.canUndo);
    edit('重做', 'redo', params.editFlags.canRedo);
    separator();
    edit('剪切', 'cut', params.editFlags.canCut);
  }
  edit('复制', 'copy', params.editFlags.canCopy);
  if (params.selectionText && !params.isEditable && excerpt?.label) add(excerpt.label, excerpt.run);
  if (params.isEditable) {
    edit('粘贴', 'paste', params.editFlags.canPaste);
    edit('粘贴为纯文本', 'pasteAndMatchStyle', params.editFlags.canPaste);
  }
  edit('全选', 'selectAll', params.editFlags.canSelectAll);
  separator();
  add('后退', () => guest.goBack(), guest.canGoBack());
  add('前进', () => guest.goForward(), guest.canGoForward());
  add('刷新', () => guest.reload());
  return Menu.buildFromTemplate(items);
}
