import { ViewPlugin, type EditorView, type ViewUpdate } from '@codemirror/view';
import { blockContainers, type DocumentSession } from '@shale/markdown-core';
import { syntaxModel } from './syntaxModel';
import { isCalloutTypeEditing, markCalloutTypeEditing, synchronizeCalloutReferences, trackCalloutReferences,
  type CalloutReferenceDocuments } from './calloutReferenceTransactions';

/** Selection/blur are structural commit boundaries. Typing inside [!type] does no Vault IO. */
export function calloutReferenceEditing(source: () => DocumentSession | undefined, documents: CalloutReferenceDocuments,
  report: (error: unknown) => void) {
  return ViewPlugin.fromClass(class {
    private owned=false;
    constructor(readonly view:EditorView){const session=source();if(session)trackCalloutReferences(session);}
    update(update:ViewUpdate){
      if(update.state.readOnly)return;
      const session=source();if(!session)return;
      if(!update.view.hasFocus&&!this.owned){
        if(update.docChanged&&!isCalloutTypeEditing(session))queueMicrotask(()=>{void synchronizeCalloutReferences(session, documents).catch(report);});
        return;
      }
      this.owned=update.view.hasFocus;
      const inside=update.view.hasFocus&&update.state.selection.ranges.some(selection=>blockContainers(update.state.field(syntaxModel)).some(block=>block.kind==='callout'&&selection.head>=block.markerFrom&&selection.head<=block.markerTo));
      markCalloutTypeEditing(session,inside);
      if(!inside&&(update.docChanged||update.selectionSet||update.focusChanged))queueMicrotask(()=>{void synchronizeCalloutReferences(session, documents).catch(report);});
    }
    destroy(){if(this.view.state.readOnly||!this.owned)return;const session=source();if(session){markCalloutTypeEditing(session,false);void synchronizeCalloutReferences(session, documents).catch(report);}}
  });
}
