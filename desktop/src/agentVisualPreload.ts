import { ipcRenderer } from 'electron';
import type { AgentBridge } from './agentTypes';

let registered = false;

// Keep the one-shot response port in the isolated world. The reader receives
// only the checked relative path or the PDF bytes and can never initiate a read.
export const installPdfClient: NonNullable<AgentBridge['onPdf']> = handle => {
  if (registered) return;
  registered = true;
  ipcRenderer.on('agent:pdf', async (event, request) => {
    const [port] = event.ports;
    if (!port) return;
    try { port.postMessage({ result: await handle(request) }); }
    catch (error) { port.postMessage({ error: String(error).slice(0, 500) }); }
    finally { port.close(); }
  });
};
