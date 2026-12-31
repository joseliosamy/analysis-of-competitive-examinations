# Medição Inicial (Baseline) — Latência na Correção de Provas

**Data da medição:** 2026-12-31  
**Branch:** `feat/correcao-rapida`  
**Ambiente:** Windows local (Node `v26.15.1`, Python `3.12.10`, PGlite, Extrator FastAPI local).

## 1. Gargalos Medidos no Fluxo Atual (Antes da Otimização)

### 1.1. Extração de Prova Real de 120 Questões (INSS 2016 — Cebraspe Digital)

| Subetapa | Tempo Baseline (ms) | Diagnóstico |
| --- | ---: | --- |
| `inspect_pdf_text_stats` (todas as páginas) | 1.668 | Abre PDF e extrai texto de todas as páginas com `pdfplumber`. |
| `needs_ocr` (10 páginas) | 1.712 | **100% redundante**: reabre o mesmo PDF e chama `inspect_pdf_text_stats` de novo. |
| `select_extractor` | 266 | **Redundante**: reabre o mesmo PDF para ler amostra de texto. |
| `extract_exam` | 1.761 | Abre o PDF pela 4ª vez para extrair questões e materiais. |
| `read_pdf_sample_text` (capa/metadados) | 258 | **Redundante**: reabre o PDF pela 5ª vez para ler as 2 primeiras páginas. |
| **Total `_run_exam_extraction` (baseline)** | **5.665** | **69% (3.904 ms) desperdiçados em reaberturas redundantes.** |
| `extract_cebraspe_answer_key` (120 itens) | 74 | Muito rápido, mas em `board_hint=AUTO` o roteador enviou para `GENERIC_MC` e retornou **0 itens**. |
| `extract_cebraspe_omr` (foto 120 itens) | 82 | Muito rápido, porém executado sequencialmente após caderno e gabarito. |

### 1.2. Gabarito Digital Curto (`SHORT_DIGITAL_KEY_2Q`, `"1 C 2 E"`)

| Métrica | Resultado Baseline |
| --- | --- |
| `needs_ocr(short_key.pdf)` | `True` (falso positivo por `avg_chars < 40`) |
| Resultado com `allow_ocr=False` | **FALHA (`429`)** — bloqueado antes de tentar ler o texto nativo. |

### 1.3. Orquestração no Backend (`ProcessingJobService.startJob`)

1. **Execução estritamente sequencial:** Caderno → Gabarito → Folha OMR → Classificação IA.
2. **Polling lento no `worker-client.ts`:** `pollIntervalMs = 2000 ms` por tarefa assíncrona (adiciona até 2–4 s de espera ociosa entre extrator e Next.js).
3. **Classificação taxonômica síncrona no caminho da nota:** `startJob()` aguarda todos os lotes de `runBatchedClassification()` antes de concluir a requisição HTTP `POST /api/processing-jobs/[jobId]/start` (tipicamente 15–40 s extras com Gemini real).
4. **Sem identificação antecipada no navegador:** upload completo obrigatório antes de checar SHA-256 ou abrir o cartão-resposta.
5. **Sem reserva atômica de cota de IA e sem cache verificado de análises de dúvidas.**

## 2. Meta de Referência (`EXAM_CORRECTION_LATENCY_PLAN.md`)

- **Nota final da prova inteira em até 8.000 ms** em pelo menos **95% (≥ 19/20)** das correções de referência (até 120 questões).
- **Zero chamadas à IA** em provas legíveis com regra conhecida.
- **Resultado parcial claramente distinguido da nota final** quando houver pendências de conferência humana.
- **Cota esgotada** encerra tentativas dependentes de IA com orientação para tentar no próximo dia, mantendo funcionais as correções que não dependem de IA.
