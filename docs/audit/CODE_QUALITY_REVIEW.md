# Auditoria de Qualidade de Código e Testes — `CODE_QUALITY_REVIEW.md`

## 1. Registro das Verificações Automatizadas Executadas

Conforme a Etapa 5, foram inspecionados todos os scripts, arquivos de configuração e suites de testes existentes no repositório.

| Verificação | Comando / Busca | Resultado | Evidência / Motivo |
| --- | --- | --- | --- |
| Inventário de scripts (`package.json`) | Inspeção da raiz (`Get-ChildItem -Force`) | **Não aplicável / Bloqueado** | `package.json` inexistente (`0` arquivos no repositório) |
| Lint | — | **Não executado** | Nenhum linter (ESLint/Biome) ou código-fonte presente |
| Typecheck (`tsc --noEmit`) | — | **Não executado** | Nenhum `tsconfig.json` ou arquivo `.ts/.tsx` presente |
| Testes Unitários | — | **Não executado (0 testes)** | Nenhuma suíte de testes existente |
| Testes de Integração | — | **Não executado (0 testes)** | Nenhuma suíte de testes existente |
| Testes E2E | — | **Não executado (0 testes)** | Nenhuma suíte Playwright/Cypress existente |
| Build de Produção | — | **Não executado** | Nenhum framework ou configuração de build presente |

---

## 2. Avaliação de Qualidade Estrutural Atual

Não há código existente para reportar defeitos de tipagem, duplicação, complexidade ciclomática ou tratamento de erros. O foco desta análise é estabelecer a **barra mínima de engenharia** desde o primeiro PR do Marco 1 para impedir acúmulo precoce de débito técnico.

---

## 3. Governança de Qualidade Recomendada para o Marco 1+

### 3.1. Tipagem e Análise Estática
- `tsconfig.json` configurado com:
  - `"strict": true`
  - `"noUncheckedIndexedAccess": true` (crucial para acessos a arrays de alternativas, segmentos de taxonomia e índices de questões)
  - `"noImplicitOverride": true`
  - `"exactOptionalPropertyTypes": true` (opcional, mas valioso nos contratos JSON)
- Proibir `any` implícito ou explícito via regra ESLint (`@typescript-eslint/no-explicit-any: error`), exigindo `unknown` + validação Zod nas fronteiras de entrada (especialmente importação JSON).
- Prettier + ESLint integrados aos scripts `npm run lint`, `npm run typecheck`, `npm run format:check`.

### 3.2. Estratégia de Testes Orientada a Risco do Domínio

Em plataformas de avaliação de concursos, **erros silenciosos de cálculo de nota ou de contagem na árvore destroem imediatamente a confiança do estudante**. A pirâmide de testes deve priorizar:

1. **Testes Unitários (Vitest) — Cobertura alvo ≥ 90% em `src/domain/`:**
   - **Assessment Engine:**
     - Questão múltipla escolha (A–E) certa, errada, em branco, anulada.
     - Questão Certo/Errado estilo Cebraspe com penalização (`+1` acerto, `-1` erro, `0` branco) e nota líquida negativa ou piso zero configurável.
     - Provas com pesos distintos por matéria/bloco (ex.: Conhecimentos Básicos peso 1, Específicos peso 2).
     - Políticas de questão anulada (`AWARD_ALL` vs `EXCLUDE_FROM_TOTAL`), inclusive casos extremos (100% anuladas, 0 respondidas, prova sem questões).
   - **Taxonomy Engine:**
     - Criação de árvore com 1, 3, 7 e 12 níveis de profundidade.
     - Normalização de nomes (acentos, maiúsculas, espaços duplicados) para detecção de duplicidades.
     - Detecção e rejeição de ciclos em movimentação de nós.
     - **Roll-up sem dupla contagem:** questão associada a dois subassuntos sob o mesmo pai deve ser contada 1 única vez no pai e na matéria.
   - **Ingestion Validator:**
     - JSON válido completo, JSON parcial/inválido, números de questão duplicados, resposta marcada fora das alternativas, `schemaVersion` incompatível, arquivo acima do limite.
2. **Testes de Integração (Vitest + PostgreSQL/Neon branch de teste):**
   - Fluxo transacional completo de `commitImport`: verifica rollback integral em caso de falha no meio da importação.
   - Verificação de isolamento multi-tenant (usuário A não lê nem altera prova/assunto do usuário B).
   - Consultas SQL recursivas / Closure Table com agregações reais no PostgreSQL.
3. **Testes E2E (Playwright):**
   - Login → Cadastro de prova → Importação JSON → Inspeção da prévia → Confirmação → Navegação no Dashboard e expansão da árvore de matérias/assuntos.
   - Validação de responsividade e ausência de erros de console em `1440px`, `768px` e `390px`.

### 3.3. Pipeline de CI (GitHub Actions)
Configurar `.github/workflows/ci.yml` já no Marco 1 executando em todo Pull Request para `main`:
1. `npm ci`
2. `npm run lint`
3. `npm run typecheck`
4. `npm run test`
5. `npm run build`
6. Proteção de branch na `main` exigindo checks verdes antes de merge.
