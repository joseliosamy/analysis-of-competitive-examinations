# Estratégia de Automação Segura — Ingestão Histórica de Provas

> **Status:** Aprovado | **Todas as 5 Ondas Concluídas** (`services/local-ingestor/` + Next.js `/admin` + Study Player)  
> **Escopo:** Automação ponta-a-ponta do pipeline local-first + GitOps para coleta, extração, validação de qualidade e publicação contínua de provas públicas de concursos brasileiros.

---

## 1. Visão Geral e Regra de Ouro da Automação Segura

O objetivo desta arquitetura é **maximizar a automação do fluxo repetitivo** e **evitar automações frágeis que geram falhas recorrentes ou poluem o banco de produção**.

**Compromisso de conformidade:** a coleta abrange exclusivamente **fontes públicas abertas** (bancas oficiais e agregadores públicos sem login fechado), respeitando atrasos educados (`CRAWLER_MIN_DELAY_SEC` / `CRAWLER_MAX_DELAY_SEC`), cache condicional (`ETag` / `Last-Modified`) e deduplicação por `SHA-256`. **Não há contorno de CAPTCHA nem acesso a áreas autenticadas.**

| Etapa / Decisão | Regime | Mecanismo de Proteção |
| --- | --- | --- |
| Descoberta em fontes públicas abertas | **100% automático** | Isolamento de falha por spider + rate limit educado |
| Download de PDFs (caderno e gabarito) | **100% automático** | Cache `ETag`/`Last-Modified` + dedup por `SHA-256` |
| Pareamento caderno ↔ gabarito (`score >= 0.85`) | **100% automático** | Score explícito de confiança |
| Pareamento ambíguo (`score < 0.85`) | **Revisão humana por exceção** | Fila `NEEDS_PAIR_REVIEW` (`ingestor review-pairs`) |
| Extração de texto, OCR local e `MediaGuard` | **100% automático** | Quarentena de imagens (não vaza questão mutilada) |
| Classificação taxonômica | **100% automático** | Cache de fingerprints + Gemini com circuit breaker diário |
| Quality Score Gate (`score >= 95`) | **Auto-publicação GitOps** | Validação JSON Schema v2.0 + invariantes semânticas |
| Quality Score Gate (`80 <= score <= 94`) | **Revisão humana por exceção** | Fila `NEEDS_REVIEW` visível em `ingestor report` |
| Quality Score Gate (`score < 80`) ou erro | **DLQ + Backoff exponencial** | `1h → 6h → 24h → FAILED_PERMANENT` |
| Sugestões de nova taxonomia | **Revisão periódica** | Exportadas em `manifests/taxonomy_proposals.json` |
| Spiders bloqueados ou layout quebrado | **Pausa isolada** | Falha em 1 banca não interrompe as demais |
| Exclusões destrutivas no banco de produção | **Manual apenas** | Nunca executadas automaticamente |

---

## 2. Arquitetura em 3 Zonas e Orçamento de Infraestrutura

A plataforma mantém separação estrita de responsabilidades para escalar dentro dos planos gratuitos de nuvem:

| Zona | Ambiente | Responsabilidade | Limites / Orçamento |
| --- | --- | --- | --- |
| **Zona 1 — Coleta & Estado Local** | Máquina local (`services/local-ingestor/`) | Spiders, Data Lake de PDFs/recortes WebP, SQLite (`state/pipeline.db`), OCR local, MediaGuard, Quality Gate e relatórios de ciclo | Armazenamento local em disco (HD externo / `DATA_LAKE_ROOT`) |
| **Zona 2 — GitOps de Dados** | Repositório privado (`concurso-analytics-data`) | JSONs v2.0 aprovados (somente texto), manifestos de hash, propostas de taxonomia e GitHub Actions | Zero binários (`.pdf`, `.png`, `.webp`, `.db` bloqueados no preflight) |
| **Zona 3 — Nuvem & Produto** | Next.js (Vercel) + Neon PostgreSQL + Cloudflare R2 | API interna (`GET /api/internal/catalog-snapshot`, `POST /api/internal/ingest-v2`), banco relacional e entrega ao usuário | Neon Free Tier `512 MB` (≈ 80k–120k questões em texto) · Cloudflare R2 `10 GB` (≈ 150k recortes WebP para a Onda 4) |

---

## 3. Pirâmide de Fontes em 3 Camadas

Para ampliar progressivamente a cobertura histórica nacional sem comprometer a confiabilidade:

1. **Camada 1 — Bancas Oficiais (Prioridade Máxima):**
   - Já suportadas na fundação: **CEBRASPE**, **FGV**.
   - Próximas (Onda 3): **FCC**, **VUNESP**, **Cesgranrio**, **IBFC**, **AOCP**, **Quadrix**.
   - Vantagem: gabarito definitivo oficial, data precisa e menor ruído de fonte/marca d'água.
2. **Camada 2 — Agregadores Públicos Abertos (Onda 3):**
   - 1 a 2 conectores para acervos públicos abertos sem autenticação, úteis para provas antigas já removidas dos sites originais das bancas.
   - Proteção: sanitização rigorosa de marcas d'água residuais (ex.: `pcimarkpci`) e validação reforçada no Quality Score Gate.
3. **Camada 3 — Coleta Assistida de Editais/Órgãos Específicos:**
   - Inclusão pontual via entrada manual de URLs/PDFs locais (`ingestor test-extract` / pasta de inbox local) para órgãos municipais, prefeituras e concursos fora das grandes bancas.

---

## 4. Cascata Universal de Extração em 4 Níveis

```mermaid
flowchart TD
    A["PDF do Caderno e Gabarito"] --> B["Nível 1: Texto Nativo Digital (PyMuPDF / pdfplumber)"]
    B --> C{"Texto legível e sem fonte (cid:X)?"}
    C -- "Sim" --> E["Nível 3: Parser Específico da Banca"]
    C -- "Não (escaneado / corrompido)" --> D["Nível 2: OCR Local (sem limite diário de API)"]
    D --> E
    E --> F{"Cobertura completa e gabarito casado?"}
    F -- "Parcial" --> G["Fallback: GenericMultipleChoiceExtractor + Multi-Caderno"]
    G --> H{"Ainda há lacunas?"}
    H -- "Sim" --> I["Nível 4: Resgate Cirúrgico com IA (orçamento controlado)"]
    F -- "Sim" --> J["MediaGuard (Quarentena de Imagens / Gráficos)"]
    H -- "Não" --> J
    I --> J
    J --> K["Quality Score Gate (0..100)"]
    K -- ">= 95" --> L["READY_TO_PUBLISH (Auto-GitOps)"]
    K -- "80..94" --> M["NEEDS_REVIEW (Fila por Exceção)"]
    K -- "< 80" --> N["DLQ + Backoff (1h → 6h → 24h → FAILED_PERMANENT)"]
```

---

## 5. Os 5 Guardrails Anti-Falhas Recorrentes

1. **Quality Score Gate Determinístico (`0..100`):**
   Cada prova validada estruturalmente recebe uma nota auditável em 5 dimensões:
   - **Completude da sequência `1..N` (30 pts):** considera questões extraídas + números em quarentena legítima de mídia; penaliza lacunas e duplicidades.
   - **Validade do gabarito oficial (25 pts):** verifica aderência da resposta ao tipo (`TRUE_FALSE`, `SINGLE_CHOICE`, `MULTIPLE_CHOICE`) ou marcação explícita de `ANULADA`.
   - **Higiene textual (20 pts):** detecta resíduos `(cid:\d+)`, marcas d'água (`pcimarkpci`, `www.pciconcursos.com.br`) e enunciados curtos demais (`< 15` caracteres). Qualquer `(cid:\d+)` impede `AUTO_PUBLISH`.
   - **Validade das alternativas (15 pts):** exige `4–5` alternativas distintas não-vazias para múltipla escolha (`2–3` recebe pontuação parcial; `< 2` ou duplicadas zeram o item).
   - **Completude de metadados e taxonomia (10 pts):** banca conhecida, ano válido, órgão/concurso/título, cargo e cobertura taxonômica `>= 90%`.
   - **Roteamento:** `>= 95` → `READY_TO_PUBLISH` · `80..94` → `NEEDS_REVIEW` · `< 80` → `DLQ_RETRY`.

2. **Dead-Letter Queue (DLQ) com Backoff Exponencial:**
   - Falhas transitórias registram `retry_count`, `error_stage`, `error_message` e `next_retry_at`.
   - Agenda de retentativas: **1ª falha → +1h**, **2ª falha → +6h**, **3ª falha → `FAILED_PERMANENT`** (encerra tentativas automáticas até intervenção).
   - Provas em `FAILED_PERMANENT` ou ainda dentro da janela de espera nunca desperdiçam tempo de ciclo nem cota de IA.

3. **Isolamento de Falhas por Spider + Lockfile Anti-Sobreposição:**
   - `state/cycle.lock` impede execuções simultâneas agendadas via PID/timestamp atômico e recupera automaticamente locks órfãos (processo morto ou expirado após `CYCLE_LOCK_STALE_MINUTES`).
   - Cada spider executa em bloco isolado: erro HTTP/layout em uma banca é registrado no relatório do ciclo sem bloquear as demais bancas.

4. **Circuit Breaker de IA + Cache Offline de Fingerprints:**
   - Reaproveita classificações via `existing_fingerprints` do `catalog_snapshot.json` antes de acionar o Gemini.
   - Se o limite diário (`GEMINI_MAX_DAILY_REQUESTS`) for atingido, o ciclo pausa o enriquecimento com IA de forma graciosa sem marcar provas como falhas.

5. **Monitoramento por Exceção e Agendamento Seguro:**
   - `ingestor report` consolida saúde por banca, fila `NEEDS_REVIEW` / `NEEDS_PAIR_REVIEW`, itens na DLQ, motivos de quarentena e consumo de IA (com saída `--json` para automação).
   - Cada execução de `ingestor run-cycle` persiste `reports/cycle-<timestamp>.json` e `reports/latest_cycle.json`.

### Verificação Contínua de Extração (Onda 2)

```powershell
# Executa os 15 cenários da Golden Regression Suite (incluindo Cebraspe INSS 2016 real quando presente)
services\local-ingestor\.venv\Scripts\ingestor.exe verify-golden

# Saída em JSON estruturado para automações
services\local-ingestor\.venv\Scripts\ingestor.exe verify-golden --json
```

Garantias adicionadas na Onda 2 (`services/local-ingestor/`):
- **Extrator espacial universal (`layout_extractor.py`):** detecção dinâmica de calha (`gutter`), suporte a páginas 1 coluna, 2 colunas e híbridas (faixa *full-width* + 2 colunas abaixo) e limpeza de cabeçalhos/rodapés marginais.
- **OCR local 2-colunas com retry (`local_ocr.py`):** pré-processamento leve (escala de cinza + autocontraste), ordenação espacial dos boxes retornados pelo `RapidOCR` e reprocessamento automático em `300 DPI` quando confiança `< 0.65` ou texto insuficiente.
- **Cascata espacial no `extractor_bridge.py`:** preserva o caminho nativo Cebraspe, compara candidato `pdfplumber_native` vs `pymupdf_spatial` pelo melhor score determinístico e mantém fallback espacial para gabaritos.
- **Pairer multi-caderno/multi-cargo (`pairer.py`):** algarismos romanos (`Tipo I..V`), cores, codinomes (`Alfa/Beta/Gama/Delta`), letras, turnos e escolaridade com penalização explícita de conflitos e `plan_all_booklet_key_pairs()`.

### Verificação de Fontes e Canary Tests (Onda 3)

```powershell
# Executa Spider Canary Tests (offline, 10 fontes)
services\local-ingestor\.venv\Scripts\ingestor.exe spider-canary

# Checagem live educada (1 requisição por index_url respeitando robots.txt) com auto-pausa isolada
services\local-ingestor\.venv\Scripts\ingestor.exe spider-canary --live

# Reativar um spider pausado (ou --all para todos)
services\local-ingestor\.venv\Scripts\ingestor.exe spider-resume --spider vunesp
```

Fontes registradas em `spiders/registry.py` (`SPIDER_REGISTRY`):
- **Camada 1 — 8 Bancas Oficiais:** `cebraspe`, `fgv`, `fcc`, `vunesp`, `cesgranrio`, `ibfc`, `aocp`, `quadrix`.
- **Camada 2 — 2 Agregadores Públicos Abertos (zero login, zero bypass):** `pci_public`, `gov_archive` (com inferência da banca oficial para deduplicação natural de `exam_key` contra a Camada 1).
- **Saúde e Auto-Pausa (`spider_health`):** 1ª falha marca `DEGRADED`; após `SPIDER_AUTO_PAUSE_FAILURES` (padrão `2`) ou falha em canary, o conector é pausado isoladamente por `SPIDER_AUTO_PAUSE_HOURS` (padrão `168h` / 7 dias) e pulado automaticamente no `run-cycle`.

### Pipeline de Imagens e Gráficos — Cloudflare R2 (Onda 4)

```powershell
# Simular promoção dos recortes WebP em quarentena (sem enviar à rede)
services\local-ingestor\.venv\Scripts\ingestor.exe promote-media --dry-run

# Enviar WebPs para o R2 e reintegrar questões como IMAGE_REF no JSON v2.0
services\local-ingestor\.venv\Scripts\ingestor.exe promote-media

# Incluir promoção R2 automaticamente durante o ciclo autônomo
services\local-ingestor\.venv\Scripts\ingestor.exe run-cycle --promote-media --auto-publish
```

Variáveis opcionais no `services/local-ingestor/.env` (apenas valores locais, nunca versionar):
- `R2_ACCOUNT_ID`, `R2_BUCKET_NAME`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_PUBLIC_BASE_URL`, `R2_KEY_PREFIX` (padrão `questions`).

Garantias:
- **Zero binários no Neon PostgreSQL e no GitOps:** apenas a URL pública HTTPS (`type: "IMAGE_REF"`) entra em `materials`.
- **Upload idempotente sem SDK pesado:** assinatura AWS SigV4 via stdlib Python (`r2_uploader.py`), `HEAD` antes do `PUT` e `Cache-Control: public, max-age=31536000, immutable`.
- **Renderização segura no Study Player:** `QuestionImageGallery` valida URLs (`https://` ou `/`), exibe fallback com retry e abre lightbox acessível com zoom (`100%`–`250%`, `Escape`, `.scroll-stable`).

### Governança, Reconciliação e Pruning de Telemetria (Onda 5)

```powershell
# Reconciliar sugestões de taxonomia contra o catálogo canônico e consolidar duplicatas
services\local-ingestor\.venv\Scripts\ingestor.exe reconcile-taxonomy

# Pruning semanal de telemetria > 90 dias (protege o limite de 512 MB do Neon)
curl -X POST https://analysis-of-competitive-examination.vercel.app/api/internal/prune-telemetry `
  -H "Authorization: Bearer $INGESTION_API_TOKEN" `
  -H "Content-Type: application/json" `
  -d '{"retentionDays": 90, "dryRun": false}'
```

Recursos entregues:
- **Reconciliador de Taxonomia (`taxonomy_reconciler.py`):** auto-merge normalizado contra `catalog_snapshot.json`, consolidação de duplicatas somando `occurrences` e ranking priorizado em `reports/taxonomy_reconciliation.json`.
- **Serviço de Governança (`TelemetryGovernanceService`):** `GET /api/admin/governance`, `POST /api/admin/governance/prune` e `POST /api/internal/prune-telemetry` com remoção segura de `integration_usage_events` / `page_access_events` antigos e compactação de `draft_payload_json` apenas em `processing_jobs` terminais (`COMMITTED`/`FAILED`).
- **Aba `/admin → GitOps & Escala`:** barra de uso do Neon `512 MB` (cor + ícone + rótulo WCAG AA), KPIs de escala, simulação/execução de pruning e tabela das últimas provas ingeridas via GitOps.

### Exemplos de Agendamento Local

- **Windows Task Scheduler (recomendado para máquina local):**
  Use os scripts em `services/local-ingestor/scripts/`:
  ```powershell
  # Visualizar registro sem criar a tarefa (dry-run)
  .\services\local-ingestor\scripts\register-windows-task.ps1 -DryRun

  # Registrar ciclo diário às 02:00 (com -MultipleInstances IgnoreNew)
  .\services\local-ingestor\scripts\register-windows-task.ps1 -RunTime "02:00"
  ```
- **Linux / macOS (cron equivalente):**
  ```cron
  0 2 * * * cd /caminho/para/services/local-ingestor && .venv/bin/ingestor run-cycle --auto-publish >> /caminho/para/lake/logs/scheduler/cron.log 2>&1
  ```

---

## 6. Roadmap em 5 Ondas e Ligação Entre Ondas

| Onda | Objetivo Principal | Status | Ligação com a Próxima Onda |
| --- | --- | --- | --- |
| **Onda 1** | **Fechar o Loop Autônomo Ponta-a-Ponta:** `ingestor run-cycle`, Quality Score Gate `0..100`, DLQ com backoff, lockfile anti-sobreposição, `ingestor report` e agendamento local seguro. | **Concluída** | Os scores por dimensão, filas `NEEDS_REVIEW` e falhas em `DLQ` passam a medir objetivamente exatamente onde o extrator atual perde pontos, guiando a Onda 2 com dados reais. |
| **Onda 2** | **Extrator Universal de Layout + OCR Local Robusto + Golden Regression Suite:** ordenação espacial de 2 colunas/híbrido via PyMuPDF, OCR local com ordenação de boxes e retry `300 DPI`, suíte fixa de 15 cenários (`ingestor verify-golden`, incl. INSS 2016 real) e `pairer.py` multi-caderno/multi-cargo com penalização de conflitos. | **Concluída** | Uma vez que o núcleo de extração alcançou 15/15 na suíte Golden com score médio `100/100`, adicionar novas bancas na Onda 3 passa a exigir apenas conectores de descoberta leves e *canary tests*. |
| **Onda 3** | **Expansão Controlada de Fontes:** `SPIDER_REGISTRY` com 8 bancas oficiais (`CEBRASPE`, `FGV`, `FCC`, `VUNESP`, `Cesgranrio`, `IBFC`, `AOCP`, `Quadrix`) + 2 agregadores públicos abertos (`pci_public`, `gov_archive`) + *Spider Canary Tests* semanais (`ingestor spider-canary`) com auto-pausa isolada (`spider_health`). | **Concluída** | Com 10 fontes públicas alimentando o ciclo diário, o principal resíduo em quarentena passa a ser questões com figuras/tabelas/gráficos, justificando o upload automático R2 da Onda 4. |
| **Onda 4** | **Pipeline de Imagens e Gráficos (R2 + Player):** uploader S3-compatível SigV4 para Cloudflare R2 (`r2_uploader.py`), promotor `promote-media` reintegrando recortes WebP como `IMAGE_REF` no JSON v2.0 e `QuestionImageGallery` com zoom acessível (`100%`–`250%`) no `/questoes/cadernos/[notebookId]`. | **Concluída** | Com cobertura textual e visual completas e automáticas, a última fronteira é a governança operacional de longo prazo e a proteção contínua do orçamento `512 MB` do Neon na Onda 5. |
| **Onda 5** | **Governança, Deduplicação Contínua e Escala:** reconciliador `ingestor reconcile-taxonomy`, serviço `TelemetryGovernanceService` com pruning seguro `> 90d` (`POST /api/internal/prune-telemetry`), compactação de `draft_payload_json` e aba **`/admin → GitOps & Escala`** monitorando o limite de `512 MB` do Neon. | **Concluída** | Pipeline autônomo completo em operação contínua de baixo custo e baixa manutenção em escala nacional. |
