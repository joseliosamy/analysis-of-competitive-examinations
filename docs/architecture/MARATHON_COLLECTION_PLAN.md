# Plano Estratégico — Modo Maratona (Coleta Contínua de Longa Duração)

> **Status:** Aprovado para implementação em 4 fases (2026-12-27)
> **Padrão operacional:** Salvar **apenas no PC local** (`autoPublish: false`) com **`dryAi: true` (0 IA)** para permitir classificação externa em lotes antes da publicação no Neon PostgreSQL.

---

## 1. Objetivo

Permitir que o administrador dispare **1 único comando** em `/admin → GitOps & Escala` (ex.: `Maratona 10h`) e deixe o `local-ingestor` coletando provas de forma contínua e resiliente por **2h a 12h**, sem travamentos, sem vazamento de memória, sem suspender o Windows e sem consumir a cota gratuita do Gemini.

A chave arquitetural é **nunca executar 10 horas em um único processo gigante**: o worker atua como um **Supervisor de Micro-Lotes** que executa rodadas curtas e isoladas, reciclando 100% da RAM a cada lote.

---

## 2. Arquitetura — Supervisor de Micro-Lotes (`MARATHON_COLLECT`)

```mermaid
flowchart TD
    UI["1 Clique no /admin: Iniciar Maratona (10h, 0 IA, só no PC)"] --> Q["Fila Neon (ingestor_remote_runs: MARATHON_COLLECT)"]
    Q --> SUP["Supervisor no PC (remote_worker.py / core/marathon.py)"]
    SUP --> W["Mantém Windows acordado (SetThreadExecutionState)"]
    SUP --> G["Pré-check: Disco >= minFreeDiskGb | Relógio < maxDuration | Cancelamento | Neon < 80%"]
    G -- "OK" --> SUB["Subprocesso isolado: run-cycle (batchMaxExams=10, 1-2 bancas em rodízio, timeout 20 min)"]
    SUB -- "Encerra e libera 100% da RAM" --> CHK["Checkpoint SQLite + summaryJson + Snapshot no /admin"]
    CHK --> COOL["Cool-down 60s (escutando Cancelar a cada 3s)"]
    COOL --> G
    G -- "Tempo / Sem provas novas / Cancelado / Disco baixo" --> END["Encerra limpo + restaura energia Windows + Relatório Final"]
```

### Os 6 escudos anti-travamento

1. **Reciclagem de memória por micro-lote (zero memory leak):** cada micro-lote (padrão `10` provas) roda em um subprocesso novo com timeout rígido (padrão `20 min`). Ao encerrar, 100% da RAM do PyMuPDF/OCR retorna ao SO. Se um PDF corrompido travar o processo, apenas aquele lote é interrompido, o item vai para DLQ e a maratona segue.
2. **Rodízio de bancas (Round-Robin anti-bloqueio):** alterna as bancas ativas a cada micro-lote (`cebraspe → fgv → fcc → vunesp → cesgranrio → ibfc → aocp → quadrix → pci_public → gov_archive`). Fontes que falharem 2x seguidas entram em `PAUSED` automaticamente sem interromper as demais.
3. **Anti-suspensão nativa do Windows:** usa `SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED)` enquanto a maratona está ativa (monitor pode apagar, PC não hiberna). Restaura ao terminar ou cancelar.
4. **Guardrails automáticos:**
   - **Disco local:** encerra de forma limpa se o espaço livre cair abaixo de `minFreeDiskGb` (padrão `5 GB`).
   - **Neon Free Tier (512 MB):** caso `autoPublish: true` seja habilitado no futuro e o banco ultrapasse `80%`, desativa publicação e continua salvando apenas localmente.
   - **Parada por esgotamento:** se `maxConsecutiveEmptyBatches` (padrão `3`) micro-lotes seguidos terminarem sem nenhuma prova nova, encerra como `SUCCEEDED`.
   - **Queda temporária de rede:** entra em espera (`WAITING_NETWORK`) com backoff (`30s → 2m → 5m`) e retoma automaticamente.
5. **Checkpoint indestrutível (SQLite):** cada prova avança de estado individualmente (`DISCOVERED → DOWNLOADED → EXTRACTED → READY_TO_PUBLISH`). Em caso de queda de energia, tudo o que já foi coletado permanece salvo e é pulado na próxima maratona.
6. **Logs enxutos no ring buffer (64 KB) + progresso estruturado:** o terminal remoto recebe resumos por lote e erros relevantes, enquanto `summaryJson` carrega o progresso estruturado em tempo real (`batchesCompleted`, `currentBoard`, `elapsedSeconds`, `remainingSeconds`, `examsProcessed`, `questionsExtracted`, `freeDiskGb`, `phase`, `stopReason`). Logs completos ficam no disco local (`logs/worker/`).

---

## 3. Fluxo de Classificação Externa (0 custo de API)

Com **`dryAi: true`** e **`autoPublish: false`** (padrão aprovado), a maratona acumula provas estruturadas em **JSON v2.0** dentro do Data Lake local sem poluir os filtros do site com questões sem matéria/assunto:

1. **Coleta bruta (`MARATHON_COLLECT`):** baixa PDFs, aplica OCR local quando necessário, extrai enunciados/alternativas/gabarito oficial e valida no Quality Gate.
2. **Exportação em lotes (`EXPORT_UNCLASSIFIED` — Fase 4):** gera arquivos compactos (`classify_batch_XXX.json`) com ~100 questões + catálogo canônico enxuto (`Matéria > Assunto > Subassunto`) e prompt pronto para ChatGPT / Gemini / Claude web.
3. **Reimportação validada (`IMPORT_CLASSIFICATIONS` — Fase 4):** valida cada retorno contra o catálogo canônico, aplica a taxonomia nas provas locais e libera para publicação limpa no Neon (`#100001+`).

---

## 4. Fases de Implementação

| Fase | Escopo | Entregáveis |
| --- | --- | --- |
| **Fase 1** | Backend, Schema & Whitelist (`MARATHON_COLLECT`) | Migration aditiva `0022` atualizando `ingestor_remote_runs_command_check`, `marathonCollectArgsSchema` + `marathonProgressSchema` em `remote-ingestor.types.ts`, atualização opcional de `summaryJson` / `reportSnapshot` em `POST /api/internal/ingestor/runs/[runId]/log`, `COMMAND_META.MARATHON_COLLECT` e testes PGlite. |
| **Fase 2** | Supervisor Python no PC (`services/local-ingestor/`) | `core/marathon.py` (micro-lotes em subprocessos isolados com timeout, Round-Robin das 10 bancas, anti-suspensão Windows, guardrails de disco/rede/esgotamento, cancelamento gracioso), comando `ingestor run-marathon`, integração em `remote_worker.py` e testes `pytest`. |
| **Fase 3** | UI **`Maratona`** em `/admin → GitOps & Escala` | Nova aba `Maratona` no lançador (duração 15m–12h, padrão 10h, `dryAi: true`, `autoPublish: false`), card/barra de progresso ao vivo acima do terminal, atualização do modal `? Ajuda` e inspeção visual em `1440px` / `768px` / `390px`. |
| **Fase 4** | Ponte de Classificação Externa | Comandos `ingestor export-unclassified` e `ingestor import-classifications` com prompt pronto, validação contra o catálogo canônico e fluxo de publicação posterior. |

---

## 5. Parâmetros Seguros (`MARATHON_COLLECT`)

| Parâmetro | Limites | Padrão | Descrição |
| --- | --- | --- | --- |
| `maxDurationMinutes` | `15..720` | `600` (10h) | Duração máxima total da maratona. |
| `batchMaxExams` | `1..25` | `10` | Quantidade máxima de provas por micro-lote. |
| `batchTimeoutMinutes` | `5..45` | `20` | Timeout rígido por subprocesso de lote. |
| `cooldownSeconds` | `10..300` | `60` | Pausa entre lotes para alívio de CPU/rede. |
| `maxConsecutiveEmptyBatches` | `1..10` | `3` | Encerra após N lotes seguidos sem provas novas. |
| `minFreeDiskGb` | `1..50` | `5` | Para com segurança se espaço livre cair abaixo. |
| `boards` | 0..10 spiders | todas ativas | Lista opcional de bancas para rodízio. |
| `since` | `1990..2100` | opcional | Ano mínimo de busca. |
| `discoverLimit` | `1..100` | `30` | Limite de descoberta de links por banca/lote. |
| `maxAiCallsPerBatch` | `0..100` | `0` | Teto de IA por lote (`0` quando `dryAi: true`). |
| `dryAi` | boolean | **`true`** | Coleta bruta sem consumir Gemini. |
| `autoPublish` | boolean | **`false`** | Salva apenas no PC para classificar antes de publicar. |
| `promoteMedia` | boolean | `false` | Promoção opcional de recortes WebP para R2. |
| `dryRun` | boolean | `false` | Modo simulação. |
