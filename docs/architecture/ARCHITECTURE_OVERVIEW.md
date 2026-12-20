# Visão Geral da Arquitetura — `ARCHITECTURE_OVERVIEW.md`

## 1. Estilo Arquitetural Adotado: Monólito Modular em Camadas

A plataforma adotará uma arquitetura de **Monólito Modular** executada em **Next.js (App Router)** sobre **Vercel**, conectada ao **Neon PostgreSQL**.

### Por que Monólito Modular (e não Microsserviços)
- O produto está em estágio greenfield voltado inicialmente a uso individual com prontidão multi-tenant (`OBJ-01`–`OBJ-10`).
- Todos os domínios (provas, questões, taxonomia, importação, avaliação e analytics) dependem de **consistência transacional ACID forte** — especialmente na importação JSON e na movimentação/mesclagem de taxonomia (`NFR-010`).
- Um monólito modular com fronteiras explícitas por módulo e núcleo de domínio puro (`src/domain/`) entrega deploy unificado, baixa latência interna, custo mínimo e alta velocidade de evolução sem os custos operacionais de sistemas distribuídos (`ADR-002`).

```mermaid
flowchart TB
    subgraph Client["Camada de Apresentacao (Browser)"]
        UI["React UI + Design System (shadcn/ui + Tailwind)"]
    end

    subgraph App["Aplicacao Next.js (Vercel Serverless)"]
        RSC["App Router Pages (Server Components)"]
        EDGE["Interface de Entrada (Server Actions + Route Handlers + Zod + Auth Guard)"]
        SVC["Camada de Servicos (Exam, Question, Taxonomy, Import, Assessment, Analytics, Search)"]
        DOM["Nucleo de Dominio Puro (Assessment Engine, Taxonomy Rules, Import Validator)"]
        REPO["Camada de Persistencia (Repositories escopados por userId + Drizzle ORM)"]
    end

    subgraph Data["Persistencia Gerenciada"]
        NEON[("Neon PostgreSQL (Pooled Runtime / Unpooled Migrations)")]
    end

    UI <-->|"RSC Payload / Actions / JSON HTTP"| RSC
    UI <-->|"Mutacoes e Previa JSON"| EDGE
    RSC --> SVC
    EDGE --> SVC
    SVC --> DOM
    SVC --> REPO
    REPO --> NEON
```

---

## 2. Stack Tecnológica Oficial Fechada (`ADR-001`)

Como a auditoria do Marco 0 comprovou ausência de qualquer stack pré-instalada no repositório (`0` dependências), não há substituição ou custo de migração de bibliotecas legadas. A stack selecionada alinha todas as preferências de engenharia com os requisitos do PRD:

| Camada | Tecnologia Definida | Responsabilidade |
| --- | --- | --- |
| Framework Full-Stack | **Next.js (App Router, LTS estável)** | Roteamento, Server Components, Server Actions, Route Handlers, metadados SEO/noindex |
| Linguagem | **TypeScript (`strict: true`)** | Tipagem ponta a ponta entre banco, domínio, contratos e interface |
| UI & Biblioteca | **React + Tailwind CSS + shadcn/ui (Radix UI)** | Design System acessível (WCAG 2.2 AA), árvore expansível, modais, tabelas e responsividade |
| Gráficos & Tabelas | **Recharts (via shadcn Charts) + TanStack Table** | Evolução temporal, barras comparativas e tabelas densas com ordenação/paginação |
| Banco de Dados | **Neon PostgreSQL (16+)** | Persistência relacional ACID, CTEs recursivas, `UNIQUE NULLS NOT DISTINCT`, `pg_trgm`, FTS em português |
| ORM & Migrations | **Drizzle ORM + `drizzle-kit`** | Schema fortemente tipado, SQL transparente para roll-ups/CTEs, migrations SQL versionadas |
| Autenticação | **Better Auth** (adapter Drizzle/PostgreSQL) | Cadastro, login, sessões em cookies `HttpOnly`/`Secure`/`SameSite=Lax`, controle total sobre `users` |
| Validação & Contratos | **Zod** | Validação de formulários, Server Actions, Route Handlers e Contrato JSON v1 |
| Testes | **Vitest + Testing Library + Playwright** | Testes unitários do domínio, integração transacional SQL, E2E e inspeção visual responsiva |
| Qualidade | **ESLint (flat config) + Prettier + `tsc --noEmit`** | Padronização estática e bloqueio de regressões no CI |
| Hospedagem & CI/CD | **GitHub + GitHub Actions + Vercel + Neon** | Preview Deployments com database branching, deploy contínuo e observabilidade |

---

## 3. Resolução de Divergências entre Marco 0, Marco 1 e Marco 2

Antes de projetar os módulos e o banco, todas as diferenças entre os documentos anteriores foram reconciliadas explicitamente:

| Ponto Avaliado | Situação Identificada | Solução Adotada na Arquitetura |
| --- | --- | --- |
| **Nomenclatura dos estados de resultado** | Marco 1 usou `WRONG` e `ANNULLED`; Marco 2 cita `INCORRECT` e `VOID`, além de `PENDING` para campo ausente (`BR-002`). | Adotar o enum canônico **`CORRECT`**, **`INCORRECT`**, **`BLANK`**, **`VOID`**, **`PENDING`** (`ADR-007`), registrando equivalência explícita (`INCORRECT` = `WRONG`, `VOID` = `ANNULLED`). |
| **Modelagem de `ExamQuestions` vs `ExamAttempts`** | Marco 0 sugeriu avaliar separação de `exam_attempts` (para reaplicação futura `FR-009` *Could Have*); Marco 2 pede evitar complexidade prematura no MVP. | No MVP, armazenar `answer_state` e `selected_answer` em `exam_questions` (`ADR-006`), mantendo o modelo enxuto e direto. O caminho de migração aditiva para `exam_attempts` no Marco 6+ fica preservado sem quebra. |
| **Tabela `AssessmentConfigurations` separada vs embutida em `Exams`** | Seção 7.1 lista `AssessmentConfigurations` como candidata; relação com `Exams` é estritamente 1:1. | Embutir os campos tipados de pontuação diretamente em `exams` (evitando JOIN 1:1 desnecessário) + criar `scoring_presets` para presets reutilizáveis do usuário (`FR-004`) e `exam_subject_weights` para pesos por matéria (`FR-018`). |
| **Identidade de Runtime Node** | Marco 0 detectou Node `v26.15.1` local (non-LTS) e `npm.ps1` bloqueado no PowerShell 5.1. | Fixar `.nvmrc` e `engines.node` em Node LTS suportado pela Vercel (22.x LTS) e documentar uso de `npm.cmd` ou ajuste de `ExecutionPolicy` no guia do ambiente local (`DEVOPS_ARCHITECTURE.md`). |
| **Ausência de aplicação local para inspeção visual** | Marco 0 e Marco 1 confirmaram repositório 100% vazio de código executável. | Registrar formalmente que a primeira inspeção visual no navegador (`/browser`) será gate obrigatório logo na conclusão do Marco de Implementação 1 (Fundação + App Shell). |

---

## 4. Princípios Arquiteturais Inegociáveis

1. **Zero acesso ao banco na UI:** Componentes React (`src/components/*` e Client Components) jamais importam Drizzle ou repositórios. Toda leitura entra por Server Components chamando Services, e toda escrita entra por Server Actions / Route Handlers validados.
2. **Domínio 100% puro e testável:** `src/domain/*` não importa `next/*`, `react` nem driver SQL (`NFR-012`).
3. **Isolamento multi-tenant obrigatório:** Todo método de serviço e repositório recebe `userId` extraído exclusivamente da sessão validada no servidor (`BR-023`, `NFR-006`).
4. **Fonte única da verdade para cálculos:** O banco guarda entradas brutas (`selected_answer`, `official_answer`, `is_void`, `scoringRule`); o `AssessmentEngine` determina estados e métricas de maneira reproduzível e sem derivação duplicada dessincronizada.
5. **Sem IA acoplada no MVP:** Ferramentas externas de IA permanecem fora da fronteira da aplicação; a comunicação ocorre exclusivamente via contrato JSON versionado (`BR-024`).
