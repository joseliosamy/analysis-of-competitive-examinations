# Roadmap de Desenvolvimento Recomendado — `ROADMAP.md`

Este roadmap parte do estado real diagnosticado no **Marco 0 (repositório 100% greenfield)** e organiza a construção do produto em marcos incrementais, cada um com valor verificável, dependências explícitas e critérios objetivos de aceite.

```mermaid
flowchart LR
    M0["Marco 0\nAuditoria\n(Concluído)"] --> M1["Marco 1\nFundação, Auth,\nDB & App Shell"]
    M1 --> M2["Marco 2\nTaxonomia Dinâmica,\nAssessment Engine &\nImportação JSON"]
    M2 --> M3["Marco 3\nDashboard Geral,\nÁrvore Expansível &\nEvolução"]
    M3 --> M4["Marco 4\nComparação de Provas,\nBanco de Questões &\nBusca Avançada"]
    M4 --> M5["Marco 5\nPolimento, Relatórios,\nRevisão Priorizada &\nProdução"]
```

---

## Marco 1 — Fundação Técnica, Banco Neon, Autenticação e App Shell

**Objetivo:** Tirar o projeto do estado vazio com base sólida, segura, testável e deployável na Vercel.

- **Dependências:** Aprovação das ADRs do Marco 0; criação do projeto Neon PostgreSQL e projeto Vercel.
- **Entregas principais:**
  1. Preparação do repositório: `.gitignore`, `.gitattributes` (LF), `.env.example`, `.nvmrc` (Node LTS compatível com Vercel).
  2. Scaffold Next.js (App Router + TypeScript strict + Tailwind CSS + shadcn/ui + Design Tokens semânticos para acerto/erro/branco/anulada).
  3. Configuração do Drizzle ORM conectado ao Neon PostgreSQL (`DATABASE_URL` pooled + `DIRECT_URL` migrations) e migration inicial das tabelas centrais (`users`, `subjects`, `taxonomy_nodes`, `taxonomy_closure`, `exams`, `questions`, `question_taxonomy_nodes`, `exam_attempts`, `question_responses`, `import_batches`, `audit_logs`).
  4. Autenticação funcional (cadastro, login, logout, proteção de rotas privadas, `noindex` nas rotas autenticadas, security headers).
  5. App Shell responsivo (Sidebar desktop `1440px`, drawer tablet/mobile `768px`/`390px`, estados vazios e de carregamento).
  6. Pipeline CI (GitHub Actions: lint, typecheck, Vitest, build) + primeira inspeção real no navegador (`/browser`) com screenshots em `1440px`, `768px` e `390px`.
- **Critérios de aceite:**
  - `npm run lint`, `npm run typecheck`, `npm run test` e `npm run build` passam com sucesso.
  - Deploy funcional em Preview na Vercel conectado ao Neon.
  - Usuário consegue criar conta, fazer login e navegar pelo shell em desktop, tablet e mobile sem erros de console.

---

## Marco 2 — Núcleo de Domínio: Assessment Engine, Taxonomia Dinâmica e Importação JSON

**Objetivo:** Entregar o coração funcional do produto — cadastrar provas, importar análises JSON validadas e gerenciar a taxonomia sem limite de profundidade.

- **Dependências:** Marco 1 concluído.
- **Entregas principais:**
  1. **Assessment Engine (`src/domain/assessment/`):** Suporte a múltipla escolha e Certo/Errado (Cebraspe com penalização), pesos por disciplina/questão e políticas de anulação (`AWARD_ALL` / `EXCLUDE_FROM_TOTAL`), com cobertura de testes unitários ≥ 90%.
  2. **Taxonomy Engine (`src/domain/taxonomy/`):** Criação sob demanda de caminhos de profundidade ilimitada, prevenção de ciclos, unicidade normalizada, movimentação e **Merge de assuntos duplicados**.
  3. **Contrato JSON v1 + Prompt Mestre:** Schema Zod estrito, documentação do formato e botão dentro do app para copiar o Prompt Mestre (com opção de injetar a taxonomia atual do usuário para reduzir duplicidades da IA).
  4. **Fluxo completo de Importação (`/imports`):** Upload/colagem de JSON → Validação server-side → Tela de Prévia (estatísticas preliminares + detecção/remapeamento de novos assuntos) → Confirmação transacional em lote (bulk insert) → Registro em `import_batches`.
  5. **Gestão de Provas (`/exams`):** Listagem, cadastro manual/edição de metadados e regras de pontuação, tela de detalhes da prova e retificação de gabarito/anulação com recálculo automático.
- **Critérios de aceite:**
  - Importação de uma prova realista de 120 questões (com 5+ níveis de taxonomia, acertos, erros, brancos e anuladas) ocorre em transação única (< 2s) com rollback garantido em erro.
  - Prévia detecta e bloqueia JSON inválido indicando exatamente qual questão/campo falhou.
  - Testes unitários e de integração validam todos os cenários de pontuação e isolamento multi-tenant.

---

## Marco 3 — Dashboard Analítico, Árvore Expansível de Matérias e Evolução Temporal

**Objetivo:** Transformar os dados importados em inteligência visual acionável para o concurseiro.

- **Dependências:** Marco 2 concluído.
- **Entregas principais:**
  1. **Dashboard Geral (`/dashboard`):** KPIs principais (aproveitamento geral, precisão nas respondidas, total de questões, média recente), gráfico de evolução temporal entre simulados, desempenho por matéria e widget "Prioridades de Revisão".
  2. **Navegação por Matérias e Painéis Expansíveis (`/subjects`):** Árvore hierárquica expansível com roll-up deduplicado (`COUNT(DISTINCT question_id)`) exibindo indicadores em cada nível e drill-down para as questões daquele subassunto.
  3. **Histórico de Simulados:** Linha do tempo filtrável por período, banca e tipo de prova.
  4. Otimização de queries (query única de roll-up via `taxonomy_closure`/CTEs, React Server Components + Suspense).
- **Critérios de aceite:**
  - Números exibidos na matéria batem exatamente com a soma deduplicada das questões sob sua subárvore.
  - Gráficos e árvore expansível funcionam com legibilidade e sem overflow em `1440px`, `768px` e `390px`.

---

## Marco 4 — Comparação de Provas, Banco de Questões e Busca Avançada

**Objetivo:** Completar a análise comparativa e a exploração detalhada do banco de questões acumulado.

- **Dependências:** Marco 3 concluído.
- **Entregas principais:**
  1. **Comparador de Provas (`/exams/compare`):** Comparação lado a lado de 2 a 4 provas/simulados por nota líquida, aproveitamento, precisão e delta por matéria/assunto.
  2. **Banco de Questões (`/questions`):** Busca textual em português (`to_tsvector` + `pg_trgm`), filtros combinados (status, matéria, qualquer subnó incluindo descendentes, banca, ano, prova), paginação server-side e estado sincronizado na URL.
  3. **Gestão Avançada de Taxonomia:** Interface dedicada para reorganizar (mover/mesclar/arquivar) assuntos com histórico em `audit_logs`.
- **Critérios de aceite:**
  - Filtrar por um nó pai (ex.: *Benefícios*) retorna todas as questões de toda a sua subárvore sem duplicatas.
  - Banco com milhares de questões (seed de carga) mantém listagem paginada e filtrada rápida (< 300ms).

---

## Marco 5 — Qualidade E2E, Relatórios, Polimento e Prontidão para Produção

**Objetivo:** Consolidar confiabilidade, observabilidade e entrega em produção.

- **Dependências:** Marco 4 concluído.
- **Entregas principais:**
  1. Suíte E2E Playwright cobrindo toda a jornada crítica e regressão visual responsiva.
  2. Relatórios exportáveis (CSV/JSON de backup do usuário e resumo imprimível/PDF do desempenho por matéria/assunto).
  3. Auditoria de segurança, acessibilidade (WCAG AA) e performance (Core Web Vitals / Lighthouse) sobre dados reais de volume.
  4. Configuração de monitoramento de erros, backups/branching no Neon e documentação de operação.
- **Critérios de aceite:**
  - Suíte E2E 100% verde no CI.
  - Zero problemas P0/P1 abertos e aplicação publicada em produção na Vercel.
