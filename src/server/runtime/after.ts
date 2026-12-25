import 'server-only';
import { after } from 'next/server';

/**
 * Executa tarefas secundarias (telemetria, auditoria fora de transacao) apos o envio
 * da resposta HTTP via `next/server` `after()`. Em Vitest, aguarda de forma deterministica.
 */
export async function runAfterResponse(task: () => Promise<void> | void): Promise<void> {
  if (process.env.VITEST === 'true') {
    try {
      await task();
    } catch (err) {
      console.error('[after] Falha silenciosa em tarefa pos-resposta:', err);
    }
    return;
  }

  try {
    after(async () => {
      try {
        await task();
      } catch (err) {
        console.error('[after] Falha silenciosa em tarefa pos-resposta:', err);
      }
    });
  } catch {
    void Promise.resolve()
      .then(task)
      .catch((err) => {
        console.error('[after] Falha silenciosa em tarefa pos-resposta (fallback):', err);
      });
  }
}
