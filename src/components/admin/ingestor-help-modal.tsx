'use client';

import * as React from 'react';
import {
  Activity,
  Check,
  Copy,
  ShieldCheck,
  Terminal,
  Wrench,
} from 'lucide-react';
import { Dialog } from '@/components/ui/dialog';

interface IngestorHelpModalProps {
  open: boolean;
  onClose: () => void;
}

type HelpTabKey = 'start' | 'commands' | 'health' | 'security';

interface CopyBlockProps {
  label: string;
  command: string;
}

function CopyableCommand({ label, command }: CopyBlockProps) {
  const [copied, setCopied] = React.useState(false);

  const handleCopy = React.useCallback(async () => {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }, [command]);

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-[var(--text-secondary)]">{label}</span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-emerald-500" aria-hidden="true" />
              Copiado
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" aria-hidden="true" />
              Copiar
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto rounded-[var(--radius-md)] border border-slate-700/60 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100">
        <code>{command}</code>
      </pre>
    </div>
  );
}

const HELP_TABS: Array<{ key: HelpTabKey; label: string; icon: React.ReactNode }> = [
  { key: 'start', label: 'Primeiros passos', icon: <Terminal className="h-3.5 w-3.5" aria-hidden="true" /> },
  { key: 'commands', label: 'Comandos', icon: <Wrench className="h-3.5 w-3.5" aria-hidden="true" /> },
  { key: 'health', label: 'Spiders & Qualidade', icon: <Activity className="h-3.5 w-3.5" aria-hidden="true" /> },
  { key: 'security', label: 'Segurança & Soluções', icon: <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" /> },
];

export function IngestorHelpModal({ open, onClose }: IngestorHelpModalProps) {
  const [activeTab, setActiveTab] = React.useState<HelpTabKey>('start');

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Guia do Local Ingestor Remoto"
      description="Documentação rápida para iniciar, monitorar e diagnosticar o daemon do seu PC sem sair desta página."
      className="max-w-2xl"
    >
      <div className="space-y-4">
        <div
          role="tablist"
          aria-label="Tópicos de ajuda do ingestor"
          className="flex flex-wrap gap-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-1"
        >
          {HELP_TABS.map((tab) => {
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.key)}
                className={`inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] px-3 py-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none ${
                  active
                    ? 'bg-[var(--brand-primary)] text-white shadow-sm'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]'
                }`}
              >
                {tab.icon}
                {tab.label}
              </button>
            );
          })}
        </div>

        {activeTab === 'start' ? (
          <div className="space-y-4 text-sm text-[var(--text-secondary)]">
            <p className="leading-relaxed">
              O daemon roda no seu computador e busca comandos aqui no painel usando{' '}
              <strong className="text-[var(--text-primary)]">apenas conexões de saída HTTPS</strong>{' '}
              (nenhuma porta precisa ser aberta no roteador ou firewall).
            </p>

            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3 text-xs leading-relaxed">
              <p className="font-semibold text-[var(--text-primary)]">Variáveis necessárias no .env do PC</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4">
                <li>
                  <code>CONCURSO_ANALYTICS_BASE_URL</code> — URL da plataforma (ex.: produção na Vercel).
                </li>
                <li>
                  <code>INGESTION_API_TOKEN</code> — mesmo token configurado nas variáveis da Vercel.
                </li>
              </ul>
            </div>

            <div className="space-y-3">
              <CopyableCommand
                label="1. Iniciar manualmente (em services/local-ingestor)"
                command="powershell -ExecutionPolicy Bypass -File .\scripts\start-worker-daemon.ps1"
              />
              <CopyableCommand
                label="2. Testar 1 heartbeat + eventual comando pendente"
                command=".\.venv\Scripts\ingestor.exe worker --once"
              />
              <CopyableCommand
                label="3. Simular inicialização automática oculta no logon (sem alterar o Windows)"
                command="powershell -ExecutionPolicy Bypass -File .\scripts\register-worker-startup.ps1 -DryRun"
              />
              <CopyableCommand
                label="4. Registrar inicialização automática no Windows"
                command="powershell -ExecutionPolicy Bypass -File .\scripts\register-worker-startup.ps1"
              />
            </div>

            <p className="text-xs leading-relaxed">
              Os logs locais do daemon são gravados em <code>logs/worker/worker-AAAAMMDD.log</code> com
              rotação automática de 14 dias.
            </p>
          </div>
        ) : null}

        {activeTab === 'commands' ? (
          <div className="space-y-3 text-xs leading-relaxed text-[var(--text-secondary)]">
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3">
              <p className="font-semibold text-[var(--text-primary)]">Maratona contínua (MARATHON_COLLECT)</p>
              <p className="mt-1">
                Executa micro-lotes isolados em rodízio entre as bancas ativas por <strong>2h a 12h</strong>{' '}
                (reciclando 100% da RAM a cada lote e impedindo suspensão do Windows). Por padrão usa{' '}
                <strong>0 IA (Dry-AI)</strong> e salva <strong>apenas no PC</strong> para classificar
                externamente antes de publicar. Encerra sozinha se atingir o tempo, faltar disco livre
                (&lt; 5 GB) ou ocorrerem N lotes vazios seguidos.
              </p>
            </div>
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] p-3">
              <p className="font-semibold text-[var(--text-primary)]">Executar ciclo completo (RUN_CYCLE)</p>
              <p className="mt-1">
                Roda descoberta, download, extração, enriquecimento por IA (com teto <code>maxAiCalls</code>)
                e Quality Gate. Use <strong>Dry-run</strong> ou <strong>Dry-AI</strong> para testar sem
                gastar cota ou publicar.
              </p>
            </div>
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] p-3">
              <p className="font-semibold text-[var(--text-primary)]">Testar spiders / Canary (SPIDER_CANARY)</p>
              <p className="mt-1">
                Verifica se os portais das bancas continuam compatíveis com os parsers. Em modo{' '}
                <strong>Live</strong>, acessa os sites reais; com <strong>Auto-pausa</strong> ligada,
                isola automaticamente fontes quebradas.
              </p>
            </div>
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] p-3">
              <p className="font-semibold text-[var(--text-primary)]">Promover figuras para R2 (PROMOTE_MEDIA)</p>
              <p className="mt-1">
                Envia recortes WebP em quarentena para o Cloudflare R2 e atualiza o JSON v2.0 com{' '}
                <code>IMAGE_REF</code>, mantendo o Neon PostgreSQL leve.
              </p>
            </div>
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] p-3">
              <p className="font-semibold text-[var(--text-primary)]">Reconciliar taxonomia (RECONCILE_TAXONOMY)</p>
              <p className="mt-1">
                Agrupa sugestões duplicadas e mescla automaticamente itens que já existem no catálogo
                canônico.
              </p>
            </div>
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] p-3">
              <p className="font-semibold text-[var(--text-primary)]">Reativar spiders & Sincronizar Snapshot</p>
              <p className="mt-1">
                <strong>SPIDER_RESUME</strong> devolve um ou todos os spiders pausados para{' '}
                <code>ACTIVE</code>. <strong>REPORT_SNAPSHOT</strong> atualiza apenas o painel local
                (fila, DLQ e saúde dos spiders) sem iniciar coleta.
              </p>
            </div>
          </div>
        ) : null}

        {activeTab === 'health' ? (
          <div className="space-y-3 text-xs leading-relaxed text-[var(--text-secondary)]">
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] p-3">
              <p className="font-semibold text-[var(--text-primary)]">Estados dos spiders</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4">
                <li>
                  <strong className="text-emerald-700 dark:text-emerald-300">Ativo (ACTIVE):</strong>{' '}
                  incluído normalmente nos ciclos automáticos.
                </li>
                <li>
                  <strong className="text-amber-700 dark:text-amber-300">Degradado (DEGRADED):</strong>{' '}
                  registrou 1 falha recente; mais uma falha consecutiva aciona auto-pausa.
                </li>
                <li>
                  <strong className="text-rose-700 dark:text-rose-300">Pausado (PAUSED):</strong>{' '}
                  pulado por 168h (7 dias) após 2 falhas consecutivas para não travar as demais bancas.
                  Use <strong>Reativar</strong> após corrigir o seletor ou site.
                </li>
              </ul>
            </div>
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] p-3">
              <p className="font-semibold text-[var(--text-primary)]">Qualidade e fila de exceções (SQLite)</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4">
                <li>
                  <strong>NEEDS_REVIEW:</strong> prova extraída, mas com score abaixo do limite de
                  publicação automática (ex.: questão com imagem em quarentena ou texto incompleto).
                </li>
                <li>
                  <strong>FAILED (DLQ):</strong> retentativa automática com backoff progressivo de{' '}
                  <code>1h → 6h → 24h</code>.
                </li>
                <li>
                  <strong>FAILED_PERMANENT:</strong> esgotou as tentativas; exige inspeção manual no PC.
                </li>
              </ul>
            </div>
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] p-3">
              <p className="font-semibold text-[var(--text-primary)]">Monitoramento inteligente de cota</p>
              <p className="mt-1">
                O painel consulta o servidor a cada <strong>3s</strong> durante uma execução ativa e a
                cada <strong>15s</strong> quando ocioso, pausando automaticamente enquanto esta aba do
                navegador estiver oculta.
              </p>
            </div>
          </div>
        ) : null}

        {activeTab === 'security' ? (
          <div className="space-y-3 text-xs leading-relaxed text-[var(--text-secondary)]">
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] p-3">
              <p className="font-semibold text-[var(--text-primary)]">Camadas de segurança ativas</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4">
                <li>Comandos restritos à whitelist fechada de 6 ações (sem execução livre de shell).</li>
                <li>Segredos (<code>Bearer</code>, API keys, URLs Postgres) são mascarados como <code>[REDACTED]</code> no PC e novamente no servidor.</li>
                <li>Ring buffer de 64 KB por execução — o histórico antigo é limpo pelo Pruning (90/180/365 dias).</li>
                <li>Zero portas expostas no PC: o worker só faz requisições HTTPS para <code>/api/internal/ingestor/*</code> com <code>INGESTION_API_TOKEN</code>.</li>
              </ul>
            </div>
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] p-3">
              <p className="font-semibold text-[var(--text-primary)]">Solução rápida de problemas</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4">
                <li>
                  <strong>Status &ldquo;Offline&rdquo;:</strong> o servidor não recebeu heartbeat há mais de 90s.
                  Verifique se o PC está ligado e se o script <code>start-worker-daemon.ps1</code> está rodando.
                </li>
                <li>
                  <strong>Execução &ldquo;Expirada&rdquo; (TIMED_OUT):</strong> uma run em andamento ficou mais
                  de 5 minutos sem enviar log ou heartbeat e foi liberada automaticamente.
                </li>
                <li>
                  <strong>Erro 409 (fila ocupada):</strong> só é permitida 1 execução ativa por vez para evitar
                  conflito no <code>cycle.lock</code> do SQLite. Aguarde concluir ou clique em{' '}
                  <strong>Cancelar execução</strong>.
                </li>
                <li>
                  <strong>Cancelamento remoto:</strong> solicita parada graciosa no próximo ciclo de log
                  (~3s) e limpa o arquivo <code>cycle.lock</code> se pertencer àquele subprocesso.
                </li>
              </ul>
            </div>
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}
