# Plano Estratégico: Integridade de Materiais, AI Layout Scout (Cadernos & Gabaritos) e Blindagem de Maratona

> **Status:** Aprovado para revisão final / pré-implementação  
> **Escopo:** `services/extractor/` (rastreável no repositório principal) + `services/local-ingestor/` (motor local SQLite/GitOps)  
> **Objetivo:** Garantir **zero perda de textos associados**, **alta taxa de extração em qualquer banca brasileira** (cadernos e gabaritos) e **zero desperdício de trabalho em maratonas de 10–12h**, mantendo custo de IA próximo de zero nos layouts conhecidos.

---

## 1. Diagnóstico Empírico (Evidência Real do Banco)

Auditoria realizada sobre as 3 provas recém-ingeridas em produção (`126` questões):

| Prova | Questões | Materiais extraídos | Questões com material | Referências de texto órfãs | Diagnóstico |
| --- | :---: | :---: | :---: | :---: | --- |
| `cebraspe:2025:telebras-25:padrao` | 50 | 5 | 31 | **0** | 100% íntegro |
| `cebraspe:2026:arsal-26:padrao` | 49 | 3 | 25 | **0** | 100% íntegro |
| `cebraspe:2026:infrasa-26-analista:padrao` | 27 | 7 | 9 | **17 (`Q#1..Q#20`)** | `Texto CG1A1` (`3.540` chars) foi extraído como `M001`, mas 3 sub-comandos curtos com barra divisora (`"Em relação ao texto CG1A1..."`, `"Acerca dos sentidos... do texto CG1A1..."`) zeraram `active_material_id` |
| `cebraspe:2026:sebrae-26-pse-1:tipo-2` | — | — | — | — | Falhou em `ANSWER_KEY_INCOMPLETE` (`2/15` = `13,3% < 80%`) por formato de gabarito não reconhecido pelo parser determinístico |

**Conclusão arquitetural:** precisamos de **defesa em profundidade em 5 camadas** cobrindo simultaneamente **textos associados**, **layout de cadernos** e **layout de gabaritos**, com **trava dura no Quality Gate** e **IA cirúrgica sob demanda com cache de assinatura**.

---

## 2. Arquitetura em 5 Camadas

### Camada 1 — Motor Universal de Vínculo de Materiais (`services/extractor/extractors/material_linker.py`)
Módulo determinístico compartilhado entre `cebraspe_exam.py` e `multiple_choice.py` (FGV, FCC, VUNESP, Cesgranrio, IBFC, AOCP, Quadrix, etc.):

1. **Índice nomeado de textos (`named_materials`):**
   - Extrai e normaliza rótulos/códigos de cada material (`CG1A1`, `CB1A1`, `CE1A1`, `1A1-I`, `TEXTO 1`, `TEXTO I`, `TEXTO II`, `TEXTO A`, `POEMA`, `CHARGE`).
2. **Resolução semântica de comandos curtos (Cebraspe e similares):**
   - Antes de limpar `active_material_id` em um comando curto (`< 180` chars):
     - Se cita código/rótulo existente (`texto CG1A1`, `Texto II`) → **re-vincula** ao material correspondente.
     - Se usa referência anafórica (*`texto precedente`*, *`texto acima`*, *`texto anterior`*, *`desse texto`*, *`dessa situação hipotética`*, *`situação hipotética apresentada`*) → **preserva** `last_material_id`.
     - Só limpa `active_material_id = None` quando o comando abre tema autônomo sem referência textual (*`A respeito de redes...`*, *`Acerca de compliance...`*).
3. **Parser universal de faixas numéricas (Múltipla Escolha):**
   - Detecta cabeçalhos de alcance comuns nas bancas brasileiras:
     - *`Para responder às questões de números 01 a 10, considere o texto...`*
     - *`Leia o texto I para responder às questões 1 a 8`*
     - *`As questões 15 a 20 baseiam-se no texto a seguir`*
   - Aplica vínculo determinístico para todo `n` em `[start..end]`.
4. **Resgate determinístico por citação literal (Backstop 0 IA, ~1 ms):**
   - Se uma questão permanecer sem `material_refs`, mas contiver referência textual ou citação entre aspas (`"Nesse contexto"`, `"cabe ao governo..."`, `"Essa transição"`):
   - Normaliza acentos/espaços e verifica se alguma citação (`>= 15` chars) ocorre literalmente em exatamente 1 `material` da mesma prova; se houver match inequívoco, vincula automaticamente.

---

### Camada 2 — Trava Dura de Integridade no Quality Gate (`quality_gate.py`)
Nova verificação determinística (`0 IA`) aplicada a **100% das provas** antes de qualquer `AUTO_PUBLISH`:

1. **Detector de Referência Textual Órfã (`ORPHAN_TEXT_REFERENCE`):**
   - Identifica questões com `material_refs == []` cujo enunciado contenha referência anafórica forte:
     - *`do texto`*, *`no texto`*, *`ao texto`*, *`pelo texto`*, *`texto precedente/acima/anterior`*,
     - *`primeiro/segundo/.../sétimo/último parágrafo`*, *`na linha X`*, *`linhas X a Y`*,
     - código explícito (`texto CG1A1`, `Texto I`, `Texto II`),
     - referência visual (`quadro/tabela/figura/gráfico/charge/tirinha acima/apresentado`).
   - **Allowlist negativa jurídica** (anti-falso-positivo em Direito/Legislação): ignora expressões como *`texto constitucional`*, *`texto da lei`*, *`texto legal`*, *`texto normativo`*, *`parágrafo único`*, *`§ 1º`*, *`texto da Constituição`*.
2. **Detector de Material Longo Órfão (`UNUSED_LONG_MATERIAL`):**
   - Sinaliza qualquer `material` com `>= 400` caracteres que ficou com **`0` questões vinculadas** (captura imediatamente casos como o `M001` de `3.540` chars da `INFRA S.A`).
3. **Regra de bloqueio (Hard Cap):**
   - Qualquer prova com `>= 1` referência textual órfã OU `>= 1` material longo sem vínculo **não pode receber `AUTO_PUBLISH`** — é automaticamente roteada para `NEEDS_REVIEW` com lista exata das questões/materiais problemáticos.

---

### Camada 3 — AI Layout Scout Sob Demanda (Cadernos **e** Gabaritos) + Cache de Assinatura (`layout_profiles`)

Uso cirúrgico e econômico de IA **apenas quando o caminho determinístico falhar ou encontrar layout inédito**, aprendendo o padrão uma única vez para reutilizar em centenas de provas:

```text
PDF (Caderno ou Gabarito)
   │
   ├─► 1) Assinatura Estrutural (0 IA):
   │      hash(doc_kind, board, num_cols, has_rects, font_signature, header_tokens)
   │      └─ Se existe em `layout_profiles` (SQLite) → aplica perfil salvo (0 tokens!)
   │
   ├─► 2) Extrator Determinístico + Material Linker + Quality Gate (0 IA):
   │      └─ Passou limpo (cobertura >= 80%, 0 órfãs, 0 engolidas)? → PRONTO (0 tokens!)
   │
   └─► 3) Anomalia detectada + IA habilitada (dry_ai=False) → AI Layout Scout (1 chamada leve):
          ├─ [BOOKLET] Envia raio-X das 2 primeiras páginas + índice de blocos (~2.5k tokens)
          │   → Recebe JSON fechado (Pydantic):
          │     • parser_strategy (cebraspe_modern_rects | cebraspe_legacy_cid | mc_2col | mc_1col | hybrid)
          │     • skip_cover_pages, header_cut_y, material_anchor_mode
          │     • question_to_material_map (resgate cirúrgico de órfãs, ~800 tokens se só faltou vínculo!)
          │
          ├─ [ANSWER_KEY] Envia texto estrutural do gabarito (1–2 páginas, ~1.5k tokens)
          │   → Recebe JSON fechado (Pydantic):
          │     • key_format (horizontal_grid | vertical_pairs | multi_booklet_matrix | multi_role_sections)
          │     • selected_section_anchor (cargo/prova exata quando o PDF tem vários cargos)
          │     • selected_booklet_column (Tipo 1 / Branca / Caderno A)
          │     • void_tokens (ex.: ["X", "*", "#", "ANULADA", "-"])
          │     • extracted_answers (para gabarito curto/tabular de 1–2 páginas, com dupla checagem)
          │
          └─ Re-executa extração + REVALIDA obrigatoriamente no Quality Gate determinístico!
              • Se passou (>= 95 e 0 órfãs) → grava perfil em `layout_profiles` (SQLite) para futuras provas com 0 IA!
              • Se ainda falhar → retém em `NEEDS_REVIEW` (nunca publica dado ruim).
```

**Orçamento & Segurança:**
- **0 chamadas de IA** em ~90%+ das provas conhecidas e **0 chamadas** durante Maratona `Coleta bruta (0 IA)`.
- **Sempre sujeito** ao `GeminiBudgetClient` / circuit breaker diário do SQLite.
- **Schema fechado (Pydantic):** a IA nunca gera código/regex arbitrário e nunca reescreve enunciados — apenas escolhe estratégia/parâmetros validados e mapeamentos verificados depois pelo Quality Gate.

---

### Camada 4 — Blindagem de Maratona 12h + Reprocessamento Zero-Desperdício

1. **Nada se perde em maratonas longas:**
   - PDFs brutos (`raw/`) e metadados permanecem intactos no PC; provas com layout inédito ficam em `NEEDS_REVIEW` (nunca descartadas, nunca publicadas quebradas).
2. **Novo comando/botão `REPROCESS_REVIEW` no painel GitOps (`/admin`):**
   - Reprocessa apenas provas retidas em `NEEDS_REVIEW` ou `FAILED` selecionadas (ex.: `ANSWER_KEY_INCOMPLETE`, `ORPHAN_TEXT_REFERENCE`), direto dos PDFs locais já baixados, acionando o **AI Layout Scout** quando habilitado e reaproveitando 100% do cache local de classificações (sem gastar IA reclassificando questões já classificadas!).
3. **Upsert não-destrutivo no Neon (`/api/internal/ingest-v2`):**
   - Ao republicar uma prova corrigida (ex.: `INFRA S.A`), atualiza `qb_materials` e `qb_question_materials` mantendo os mesmos `public_id` (`#100100`–`#100126`), histórico de respostas, comentários da comunidade e favoritos.

---

### Camada 5 — Regressão Automatizada & Visibilidade no Painel

- **Suíte `test_material_and_scout_integrity.py`:**
  - Provas reais: `SEPLAG-AL (2026)`, `INFRA S.A (2026)`, `ARSAL (2026)`, `TELEBRAS (2025)` → `0` órfãs, `0` engolidas, `0` materiais longos sem vínculo.
  - Múltipla escolha (`FGV`/`FCC`/`VUNESP`/`Cesgranrio`): faixas numéricas `questões 01 a 10` e `Texto I`/`Texto II`.
  - Quality Gate: bloqueio garantido da `INFRA S.A` antiga (`NEEDS_REVIEW`), aprovação da corrigida (`AUTO_PUBLISH`), allowlist jurídica sem falsos positivos.
  - AI Layout Scout (mockado): fallback de caderno, fallback de gabarito (`SEBRAE` multi-cargo/incompleto) e cache hit em `layout_profiles` com `0` chamadas na 2ª prova.
- **Painel GitOps (`/admin`):**
  - Na tabela `Em revisão`, destacar badges claros (`Texto órfão`, `Gabarito incompleto`, `Material sem vínculo`) e o botão para reprocessar com o AI Scout.

---

## 3. Roadmap de Execução em 4 Etapas

| Etapa | Entregáveis Principais | Critério de Conclusão |
| :---: | --- | --- |
| **Etapa 1** | `material_linker.py` universal + correção em `cebraspe_exam.py` (textos nomeados `CG1A1`, comandos anafóricos, citação literal) + integração em `multiple_choice.py` | `INFRA S.A`, `SEPLAG-AL`, `ARSAL` e `TELEBRAS` com **0 referências órfãs** e **0 materiais longos sem vínculo** |
| **Etapa 2** | Trava `material_integrity` no `quality_gate.py` (referência órfã + material longo órfão + allowlist jurídica) + testes automatizados (`pytest`) | `INFRA S.A` antiga bloqueada (`NEEDS_REVIEW`); corrigida aprovada (`AUTO_PUBLISH`); `pytest` 100% verde |
| **Etapa 3** | Tabela `layout_profiles` no SQLite + `layout_scout.py` (AI Layout Scout sob demanda para **Cadernos** e **Gabaritos** + AI Material Linker fallback) integrado ao `extractor_bridge.py` + validação real no `SEBRAE 2026` (`ANSWER_KEY_INCOMPLETE`) | Fallback de gabarito e caderno testado em `pytest` + cache hit `0 IA` na 2ª execução |
| **Etapa 4** | Republicação limpa da `INFRA S.A` no Neon (validando `#100108` com `⊕ Texto associado`) + comando `REPROCESS_REVIEW` no worker e no painel GitOps (`/admin`) | `#100108` exibindo `Texto CG1A1` recolhido no site; `lint`, `typecheck`, `vitest`, `pytest` e `next build` verdes |
