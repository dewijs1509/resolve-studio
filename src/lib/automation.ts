// Bridges external commands (MCP / HTTP queue) to the editor command layer inside the open studio window.
import { api } from './api';
import { executeEditorCommand } from './editorCommands';
import { useStore } from '../store';

let timer: number | null = null;
let ticking = false;
const inFlight = new Set<string>();

async function tick() {
  if (ticking || typeof document === 'undefined') return;
  ticking = true;
  try {
    const { commands } = await api.automationPoll();
    if (commands.length) useStore.getState().refreshAutomationInfo();
    for (const cmd of commands) {
      if (inFlight.has(cmd.id)) continue; inFlight.add(cmd.id);
      void (async () => {
        try {
          const r = await executeEditorCommand(cmd.type, cmd.params || {});
          await api.automationResult({ id: cmd.id, ok: r.ok, result: r.result, error: r.error });
        } catch (err) {
          await api.automationResult({ id: cmd.id, ok: false, error: (err as Error).message }).catch(() => { /* ignore */ });
        } finally { inFlight.delete(cmd.id); useStore.getState().refreshAutomationInfo(); }
      })();
    }
  } catch { /* server offline or restarting — keep polling quietly */ } finally { ticking = false; }
}

export function startAutomationPoll() {
  if (timer !== null || typeof window === 'undefined') return;
  timer = window.setInterval(() => { void tick(); }, 650); void tick();
}
export function stopAutomationPoll() { if (timer !== null) { window.clearInterval(timer); timer = null; } }

/** Polls a render job to completion for batch processing. Resolves with the final status text. */
export async function waitForJob(jobId: string, timeoutMs = 600000): Promise<{ status: string; url?: string; error?: string; fileName?: string }> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try { const { job } = await api.getJob(jobId); if (['Completed', 'Failed', 'Cancelled'].includes(job.status)) return { status: job.status, url: job.url, error: job.error, fileName: job.fileName }; } catch (err) { return { status: 'Failed', error: (err as Error).message }; }
    await new Promise(r => setTimeout(r, 900));
  }
  return { status: 'timeout', error: 'Timed out waiting for the render.' };
}
