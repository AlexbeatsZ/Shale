export class ToolsUnavailable extends Error {}

export interface FunctionTool {
  type: 'function'; name: string; description: string; parameters: Record<string, unknown>; strict: false;
}
export interface Call { type: 'function_call'; name: string; arguments: string; call_id: string }
export interface ToolImageItem { type: 'message'; role: 'user'; content: string; images: string[]; call_id?: string }
export type Item = Call | { type: 'reasoning'; encrypted_content: string; summary: [] }
  | { type: 'message'; role: 'assistant'; phase: 'commentary'; content: string }
  | ToolImageItem
  | { type: 'function_call_output'; call_id: string; output: string };
export type InputItem =
  | { type: 'message'; role: 'developer' | 'user' | 'assistant'; content: string; images?: string[] }
  | { type: 'message'; role: 'assistant'; phase: 'commentary'; content: string }
  | Call
  | { type: 'reasoning'; encrypted_content: string; summary: [] }
  | { type: 'function_call_output'; call_id: string; output: string };
export interface Functions { tools: FunctionTool[]; toolItems: Item[] }

// Rebuild only locally recognized fields. Never replay role messages from an upstream event.
export class FunctionStream {
  private items: Item[] = [];
  private chat = new Map<number, Call>();
  get hasChatCalls() { return this.chat.size > 0; }
  private reasoning = new Set<string>();
  private completedCalls = new Map<string, number>();
  // Only text actually streamed to the UI can become a public progress message.
  private publicText = '';
  text(piece: string) { this.publicText += piece; }
  private flushText() {
    if (this.publicText.trim())
      this.items.push({ type: 'message', role: 'assistant', phase: 'commentary', content: this.publicText });
    this.publicText = '';
  }
  private add(item: Item | undefined, snapshot = false) {
    if (!item) return;
    if (item.type === 'function_call') {
      const call: Call = { type: 'function_call',
        name: typeof item.name === 'string' ? item.name : '',
        arguments: typeof item.arguments === 'string' ? item.arguments : '',
        call_id: typeof item.call_id === 'string' ? item.call_id : '' };
      // Only the terminal snapshot mirrors output_item.done. Conflicting or
      // repeated IDs inside one batch are separate (rejected) calls.
      const key = JSON.stringify(call);
      const count = this.completedCalls.get(key) ?? 0;
      if (snapshot && count) { this.completedCalls.set(key, count - 1); return; }
      if (!snapshot) this.completedCalls.set(key, count + 1);
      this.flushText();
      this.items.push(call);
    } else if (item.type === 'reasoning' && typeof item.encrypted_content === 'string' &&
        item.encrypted_content.trim() && !this.reasoning.has(item.encrypted_content)) {
      this.reasoning.add(item.encrypted_content);
      this.flushText();
      this.items.push({ type: 'reasoning', encrypted_content: item.encrypted_content, summary: [] });
    }
  }
  event(event: { type?: string; item?: Item; response?: { output?: Item[] }; choices?: { delta?: {
    tool_calls?: { index: number; id?: string; function?: { name?: string; arguments?: string } }[]
  } }[] }, responses: boolean) {
    if (responses) {
      if (event.type === 'response.output_item.done') this.add(event.item);
      if (event.type === 'response.completed' && Array.isArray(event.response?.output))
        for (const item of event.response.output) this.add(item, true);
    } else {
      for (const part of event.choices?.[0]?.delta?.tool_calls ?? []) {
        const call: Call = this.chat.get(part.index) ?? { type: 'function_call', name: '', arguments: '', call_id: '' };
        call.name += part.function?.name ?? '';
        call.arguments += part.function?.arguments ?? '';
        call.call_id += part.id ?? '';
        this.chat.set(part.index, call);
      }
    }
  }
  finish() {
    for (const call of this.chat.values()) this.add(call);
    return this.items.some(i => i.type === 'function_call') ? this.items : [];
  }
}
export function chatItems(items: Item[]) {
  let progress = '';
  return items.flatMap((item): unknown[] => {
    if (item.type === 'message') {
      if (item.role === 'user') {
        return [{
          role: 'user',
          content: item.images?.length
            ? [{ type: 'text', text: item.content }, ...item.images.map(url => ({ type: 'image_url', image_url: { url } }))]
            : item.content,
        }];
      }
      progress += item.content;
      return [];
    }
    if (item.type === 'function_call') {
      const content = progress || null;
      progress = '';
      return [{ role: 'assistant', content, tool_calls: [{ id: item.call_id, type: 'function',
        function: { name: item.name, arguments: item.arguments } }] }];
    }
    return item.type === 'function_call_output' ? [{ role: 'tool', tool_call_id: item.call_id, content: item.output }] : [];
  });
}
