# Revisão de Arquitetura — `ARCHITECTURE_REVIEW.md`

## 1. Estado Arquitetural Atual

Como o repositório possui **0 arquivos de código**, não existe arquitetura implementada, nem dívida estrutural herdada (acoplamento, código duplicado, componentes monolíticos ou dependências circulares). O risco principal neste estágio é **arquitetural preventivo**: começar o Marco 1 sem delimitar fronteiras claras entre domínio educacional, persistência, ingestão e apresentação, o que rapidamente transformaria componentes React ou Route Handlers em código acoplado e difícil de testar.

---

## 2. Arquitetura Recomendada: Monólito Modular em Camadas (Next.js App Router)

Para um produto EdTech analítico hospedado na Vercel com Neon PostgreSQL, a arquitetura mais equilibrada entre velocidade de entrega no MVP e escalabilidade futura é um **Monólito Modular** com **Núcleo de Domínio Puro (Framework-Agnostic)**.

```mermaid
flowchart TD
    UI["Camada de Apresentação (App Router Pages, Server/Client Components, Design System)"]
    API["Camada de Aplicação (Server Actions & Route Handlers + Auth Guard + Zod)"]
    DOM["Camada de Domínio Pura (Assessment Engine, Taxonomy Tree & Roll-up, Import Normalizer)"]
    DATA["Camada de Infraestrutura / Dados (Repositories, Drizzle ORM, Queries SQL/CTEs)"]
    DB[("Neon PostgreSQL")]

    UI --> API
    UI -.->|"Leitura direta via Server Components"| DATA
    API --> DOM
    API --> DATA
    DATA --> DB
```

### Princípio-Chave: Domínio Puro Testável sem Banco e sem React

Toda regra crítica de negócio deve viver em módulos TypeScript puros (`src/domain/...`), sem imports de `next/*`, `react` ou ORM:

1. **Assessment Engine (`src/domain/assessment/`):**
   - Classificação individual da questão: `CORRECT`, `WRONG`, `BLANK`, `ANNULLED`.
   - Regras de pontuação configuráveis por prova/banca (ex.: `STANDARD_POSITIVE`, `CEBRASPE_PENALTY`, pesos por disciplina/questão, política de questão anulada: `AWARD_ALL` vs `EXCLUDE_FROM_TOTAL`).
   - Cálculo de nota bruta, nota líquida, nota máxima possível e percentual de aproveitamento (tratando divisão por zero quando todas as questões são anuladas ou prova vazia).
2. **Taxonomy Engine (`src/domain/taxonomy/`):**
   - Normalização de caminhos hierárquicos vindos do JSON (ex.: `["Direito Previdenciário", "Benefícios", "Benefícios em espécie", "Salário-família"]`), remoção de espaços extras, normalização Unicode/case-insensitive para detecção de duplicidades semânticas.
   - Construção da árvore em memória a partir de lista plana (`parent_id`) e **agregação bottom-up (roll-up)** com garantia de não contar duas vezes a mesma questão caso ela seja associada a múltiplos nós ou a um nó pai e filho.
   - Validação de prevenção de ciclos antes de operações de reparenting/movimentação.
3. **Ingestion & Validation Pipeline (`src/domain/ingestion/`):**
   - Contrato JSON versionado (`schemaVersion: "1.0"`) em Zod.
   - Validação sintática (tipos, enums, limites) e **validação semântica** (ex.: número de questão duplicado na mesma prova, alternativa marcada inexistente no conjunto de alternativas, gabarito ausente em questão não anulada, caminho de assunto vazio).
   - Geração de **Import Preview (Diff)** comparando o JSON submetido com o banco do usuário: quais assuntos já existem, quais novos nós de taxonomia serão criados, estimativa imediata de acertos/erros/brancos/anuladas e nota preliminar antes de qualquer escrita no banco.

---

## 3. Estrutura de Diretórios Sugerida para o Marco 1

```text
src/
├── app/
│   ├── (public)/                  # Landing, login, cadastro (indexáveis por SEO)
│   ├── (dashboard)/               # Área autenticada (noindex, layout com sidebar)
│   │   ├── dashboard/             # Visão geral e evolução temporal
│   │   ├── exams/                 # Listagem, criação, detalhes e comparação de provas
│   │   ├── imports/               # Fluxo de importação JSON (upload/cola -> prévia -> confirmação)
│   │   ├── subjects/              # Navegação por matérias e árvore expansível de assuntos
│   │   ├── questions/             # Banco de questões com busca avançada e filtros
│   │   └── settings/              # Preferências, bancas/regras de pontuação padrão
│   └── api/                       # Route Handlers (auth, import preview/commit, exports, health)
├── components/
│   ├── ui/                        # Primitivos do Design System (shadcn/ui)
│   ├── charts/                    # Componentes padronizados de gráficos (evolução, barras, comparativos)
│   ├── taxonomy/                  # TreeView expansível, breadcrumb de taxonomia, seletores
│   └── exams/                     # Cards de prova, badges de status, prévia de importação
├── domain/                        # Regras puras (zero dependências de Next/DB)
│   ├── assessment/
│   ├── taxonomy/
│   ├── ingestion/
│   └── analytics/
├── server/                        # Código server-only ("import 'server-only'")
│   ├── auth/                      # Sessão, requireUser(), helpers de autorização
│   ├── db/                        # Conexão Neon, schema Drizzle, migrations
│   ├── repositories/              # Acesso a dados escopado por userId
│   └── services/                  # Orquestração transacional (ex.: commitExamImport)
└── lib/                           # Utilitários compartilhados (formatação PT-BR, datas, cn)
```

---

## 4. Separação de Responsabilidades e Decisões Transversais

### 4.1. Busca Avançada e Filtragem
- A navegação e filtragem do banco de questões (por texto do enunciado, matéria, qualquer subnível da árvore de assuntos incluindo descendentes, banca, ano, status `acerto/erro/branco/anulada` e prova) deve ser **stateful na URL (`searchParams`)**, permitindo compartilhamento interno, botão voltar consistente e execução direta no Server Component.
- No banco, filtrar por um assunto intermediário (ex.: *Benefícios*) deve retornar todas as questões classificadas em *Benefícios* **e em todos os seus subníveis** (*Benefícios em espécie → Salário-família → Requisitos*), usando CTE recursiva ou `ltree`/`closure_table`.

### 4.2. Arquitetura de Informação, UX e Design System
- **Hierarquia cognitiva para concurseiros:** O usuário precisa responder rapidamente a três perguntas: *(1) Como estou evoluindo ao longo dos simulados? (2) Onde estou perdendo mais pontos hoje? (3) Quais subassuntos específicos devo revisar agora?*
- **Design Tokens semânticos:** Definir desde o início tokens consistentes para os 4 estados de questão (`correct` = verde, `wrong` = vermelho, `blank` = neutro/âmbar suave, `annulled` = azul/roxo neutro) com contraste WCAG AA e suporte por ícones/labels (nunca depender apenas de cor para daltonismo).
- **Responsividade estrutural:** Em desktop (`1440px`), sidebar fixa + área analítica com cards e árvore expansível em colunas; em tablet (`768px`), sidebar colapsável/drawer; em mobile (`390px`), navegação em drawer/bottom bar e tabelas/árvores convertidas em cards empilhados com indentação controlada para não estrangular árvores profundas.

### 4.3. SEO e Políticas de Indexação
- Páginas públicas (landing page, documentação do prompt/formato JSON, página de login) devem ter metadados OpenGraph, `sitemap.xml` e `robots.txt` configurados.
- Todas as rotas autenticadas (`/dashboard`, `/exams`, `/imports`, `/subjects`, `/questions`) devem retornar `robots: { index: false, follow: false }` e `X-Robots-Tag: noindex, nofollow` para proteger a privacidade do candidato e evitar desperdício de rastreamento.

### 4.4. Tratamento de Erros e Observabilidade
- Padronizar um tipo `Result<T, DomainError>` ou envelope consistente de erro na camada de aplicação com códigos estruturados (`VALIDATION_ERROR`, `CONFLICT`, `NOT_FOUND`, `UNAUTHORIZED`).
- Adotar logging estruturado (sem vazar payloads sensíveis ou segredos) e `error.tsx` / `not-found.tsx` por segmento de rota no App Router.
