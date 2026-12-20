# ADR-003: Organização Modular e Separação de Responsabilidades

- **Status:** Aceita
- **Data:** 2026-12-20

## 1. Contexto
O produto possui 9 domínios funcionais distintos (autenticação, provas, questões, taxonomia, importação, avaliação, analytics, histórico e busca) com risco elevado de mistura entre regras matemáticas e componentes de interface.

## 2. Problema
Como organizar o código-fonte para garantir alta testabilidade do motor de avaliação e manutenibilidade contínua sem fragmentação excessiva.

## 3. Alternativas Avaliadas
1. **Organização por camada técnica pura** (`controllers/`, `services/`, `repositories/` globais).
2. **Organização por módulos funcionais (`src/modules/*`)** com núcleo de domínio puro, serviços de aplicação e repositórios por domínio.
3. **Hexagonal estrita com injeção de dependência via container (Inversify/TSyringe).**

## 4. Decisão
Adotar **módulos funcionais (`src/modules/{authentication,exams,questions,taxonomy,imports,assessment,analytics,history,search}`)** com serviços objetivos (`ExamService`, `QuestionService`, `TaxonomyService`, `ImportService`, `AssessmentEngine`, `AnalyticsService`, `HistoryService`, `SearchService`) e grafo de dependências acíclico (DAG).

## 5. Justificativa
- Alta coesão: tudo que pertence a um domínio (schemas Zod, regras puras, repositório, serviço) fica próximo e fácil de evoluir.
- Evita boilerplate pesado de containers de DI, mantendo funções puras em `assessment/` 100% testáveis com Vitest sem banco.

## 6. Consequências
- Clareza imediata sobre onde cada regra mora e quem pode chamar quem.
- Proibição explícita de imports de banco/ORM em `src/components/` e de React/Next em `src/modules/assessment/`.

## 7. Riscos
- Dependências circulares entre `exams`, `questions` e `taxonomy`. **Mitigação:** respeitar o DAG definido em `MODULE_BOUNDARIES.md` e verificar no CI/code review.
