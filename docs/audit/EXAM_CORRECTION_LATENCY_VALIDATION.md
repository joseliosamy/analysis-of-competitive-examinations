# Relatório de Validação — Aceleração da Correção de Provas

**Data:** 2026-12-31  
**Branch:** `feat/correcao-rapida`  
**Plano implementado:** [EXAM_CORRECTION_LATENCY_PLAN.md](../architecture/EXAM_CORRECTION_LATENCY_PLAN.md)  
**Baseline anterior:** [EXAM_CORRECTION_LATENCY_BASELINE.md](EXAM_CORRECTION_LATENCY_BASELINE.md)

## 1. Comparação Baseline vs. Otimizado

| Cenário / Etapa | Baseline (Antes) | Otimizado (Depois) | Ganho |
| --- | ---: | ---: | --- |
| Extração INSS 2016 (120Q digital, Python) | `5.785 ms` | `1.992 ms` | **-65,6% (~2,9x mais rápido)** |
| Gabarito INSS 2016 (`board_hint=AUTO`) | `536 ms` (**0 itens!**) | `102 ms` (**120 itens**) | **-81,0% e correção de bug** |
| Gabarito digital curto (`1 C 2 E`, `allow_ocr=False`) | **FALHA 429 (acionava OCR)** | **`4 ms` (nativo, 0 OCR)** | **Corrigido** |
| Jornada E2E real no Chromium (INSS 2016 120Q PDF + Gabarito PDF + Foto OMR → Nota `62,00`) | `25–50+ s` (sequencial + classificação síncrona) | **`7.428 ms` (`<= 8.000 ms`)** | **Meta de 8s atingida ponta a ponta** |
| Conjunto de referência (20 provas ≤ 120Q: Cebraspe, FGV, FCC, Vunesp; OMR, TEXT, MANUAL, anuladas, regra própria) | N/A | **20/20 (100% ≤ 8s), `629 ms` no lote, 0 chamadas à IA** | **Acima da meta ≥ 95%** |

## 2. Cobertura das Decisões e Requisitos

- **Etapa 1 (Medição inicial):** [latency-tracker.ts](../../src/modules/processing/latency-tracker.ts) instrumenta `receiveMs`, `identifyMs`, `extractExamMs`, `extractKeyMs`, `extractAnswersMs`, `scoringRuleMs`, `doubtCheckMs`, `evaluateMs`, `persistMs`, `timeToCardOpenMs`, `timeToScoreMs`, `timeToReviewPromptMs`, `timeFromReviewToFinalScoreMs`, `executionPath`, `aiCallsInScorePath` e `ocrApplied`.
- **Etapa 2 (Caminho da nota):**
  - Extração em passagem única (`pypdf` + reuso de stats) e leitura nativa antes de OCR inclusive em gabaritos curtos e PDFs mistos ([ocr_space.py](../../services/extractor/ocr_space.py), [app.py](../../services/extractor/app.py)).
  - Paralelização de uploads, leituras de storage e chamadas `/extract/exam` + `/extract/key` + `/extract/omr`, com reconciliação de caderno em 0 ms em memória e polling acelerado (`250 ms` com teto `800 ms`).
  - Isolamento do cálculo da nota da classificação taxonômica: a nota é calculada imediatamente pelo motor canônico ([engine.ts](../../src/modules/assessment/engine.ts) via [score-evaluator.ts](../../src/modules/processing/score-evaluator.ts)) e a classificação por assunto segue em segundo plano via `runAfterResponse`.
  - Seleção direta de prova no catálogo (`/api/processing-jobs/catalog`), identificação comprovada (`/api/processing-jobs/identify`), sobrescrita pelo gabarito específico enviado pelo usuário (Decisão 10) e precedência de regras de pontuação (`EXAM_INSTRUCTIONS > BOARD_DB > AI_INFERRED > DEFAULT_FALLBACK`, tabela `board_scoring_rules`, migration [0026_supreme_loa.sql](../../drizzle/0026_supreme_loa.sql)).
- **Etapa 3 (Navegador e cartão):**
  - Sondagem fora da thread principal em Web Worker + SHA-256 no navegador com transferência automática ao servidor mantendo o mesmo `jobId` ([browser-pdf-probe.ts](../../src/lib/processing/browser-pdf-probe.ts), [browser-extraction-contract.ts](../../src/modules/processing/browser-extraction-contract.ts)).
  - Cartão-resposta antecipado ([early-answer-card.tsx](../../src/components/provas/early-answer-card.tsx)) liberado assim que quantidade e tipo de questão são conhecidos, permitindo enviar marcações durante a leitura (`earlySaved`), com cronômetro de 8s a partir do envio, banner explicativo acima de 8s com etapa real e recuperação ao recarregar a página (`?job=<jobId>`).
- **Etapa 4 (Dúvidas, cache verificado e reserva atômica de cota):**
  - Verificações determinísticas pós-leitura ([doubt-detector.ts](../../src/modules/processing/doubt-detector.ts)), lotes pequenos (máx. 5), conferência independente das propostas da IA e painel dedicado **Conferência necessária** (`/api/processing-jobs/[jobId]/resolve-doubts`) com distinção explícita entre **Resultado Parcial** e **Nota Pronta**.
  - Cache de conteúdo verificado sem dados individuais (`verified_ai_analyses`, [verified-ai-cache.ts](../../src/modules/processing/verified-ai-cache.ts)): reutiliza somente registros `AUTO_VERIFIED` ou `HUMAN_VERIFIED`.
  - Reserva atômica de cota (`ai_quota_reservations`, [usage/service.ts](../../src/modules/usage/service.ts)): previne estouro concorrente, protege 20% para correções em andamento, impõe teto por prova, expira reservas vencidas e encerra tentativas dependentes de IA quando a cota diária esgota com orientação para tentar no próximo dia — mantendo funcionais as provas legíveis sem IA.
  - Commit serializado por `jobId` garantindo nota única sob cliques ou requisições simultâneas.

## 3. Verificações Executadas

| Verificação | Resultado |
| --- | --- |
| `npm.cmd run typecheck` (`tsc --noEmit`) | **Passou (0 erros)** |
| `npm.cmd run lint` (`eslint .`) | **Passou (0 erros, 0 warnings)** |
| `npm.cmd run test -- --maxWorkers=1` (Vitest completo) | **62 arquivos / 218 testes aprovados** |
| `pytest tests -q` (`services/extractor`) | **56 testes aprovados** |
| `npm.cmd run build` (`next build --webpack`) | **Passou (91 rotas API + páginas)** |
| Inspeção visual real no Chromium (`1440×900`, `768×1024`, `390×844`) | **Zero overflow horizontal, 0 erros de console, 0 falhas de rede, INSS 2016 120Q E2E em `7.428 ms` com nota `62,00` e recuperação após reload confirmada** |
