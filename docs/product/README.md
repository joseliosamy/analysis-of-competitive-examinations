# Especificação Funcional do Produto (PRD) — Marco 1

Este diretório contém a especificação funcional completa, os requisitos de produto, as regras de negócio, os fluxos de utilização, os critérios de aceite e a matriz de rastreabilidade da plataforma **Análise de Provas e Simulados de Concursos Públicos** (`analysis-of-competitive-examinations`).

## Base de Continuidade (Marco 0)

Esta especificação foi elaborada diretamente sobre os achados factuais da auditoria técnica do Marco 0 ([docs/audit/README.md](../audit/README.md)):

- **Estado real do repositório:** 100% greenfield (sem código-fonte, rotas, banco ou servidor local executável). Por esse motivo, a verificação visual em servidor local (Seção 20 do protocolo) não pôde ser executada neste marco, mantendo-se pendente para a primeira entrega executável de interface.
- **Infraestrutura validada:** Vercel + Neon PostgreSQL aprovados na auditoria por suportarem nativamente hierarquias dinâmicas (`WITH RECURSIVE` / `taxonomy_closure`), transações ACID para importação JSON e busca textual em português (`to_tsvector` + `pg_trgm`).
- **Diretriz de escopo:** Alimentação inicial via **importação JSON validada** produzida por IA externa (sem integração direta com APIs de IA no MVP), uso individual com arquitetura preparada para múltiplos usuários isolados por `user_id`.

## Guia de Leitura e Índice

| Ordem | Documento | Propósito |
| --- | --- | --- |
| 1 | [PRODUCT_VISION.md](./PRODUCT_VISION.md) | Visão do produto, problema resolvido, objetivos (`OBJ-01` a `OBJ-10`) e público-alvo |
| 2 | [PRD.md](./PRD.md) | Especificação integrada de todos os módulos funcionais, dashboard, histórico e busca |
| 3 | [MVP_SCOPE.md](./MVP_SCOPE.md) | Classificação MoSCoW (*Must*, *Should*, *Could*, *Won't Have Now*) com justificativas |
| 4 | [FUNCTIONAL_REQUIREMENTS.md](./FUNCTIONAL_REQUIREMENTS.md) | Requisitos funcionais detalhados (`FR-001` a `FR-040`) com prioridades e dependências |
| 5 | [NON_FUNCTIONAL_REQUIREMENTS.md](./NON_FUNCTIONAL_REQUIREMENTS.md) | Requisitos não funcionais mensuráveis (`NFR-001` a `NFR-014`) |
| 6 | [BUSINESS_RULES.md](./BUSINESS_RULES.md) | Regras de negócio (`BR-001` a `BR-024`), fórmulas do Assessment Engine e 8 testes conceituais |
| 7 | [USER_FLOWS.md](./USER_FLOWS.md) | Diagramas Mermaid e jornadas principais (`UF-A` a `UF-E`) com exceções |
| 8 | [USE_CASES.md](./USE_CASES.md) | Casos de uso detalhados (`UC-01` a `UC-10`) com pré-condições, fluxos alternativos e exceções |
| 9 | [ACCEPTANCE_CRITERIA.md](./ACCEPTANCE_CRITERIA.md) | Critérios verificáveis *Dado que / Quando / Então* (`AC-001` a `AC-040`, `AC-NFR-01` a `AC-NFR-14`) |
| 10 | [ASSUMPTIONS_AND_DECISIONS.md](./ASSUMPTIONS_AND_DECISIONS.md) | Premissas, decisões adotadas, alternativas descartadas e pendências para revisão |
| 11 | [GLOSSARY.md](./GLOSSARY.md) | Terminologia oficial do domínio de concursos, avaliação e taxonomia |
| 12 | [TRACEABILITY_MATRIX.md](./TRACEABILITY_MATRIX.md) | Matriz completa relacionando `OBJ` → `FR/NFR` → `BR` → `UF/UC` → `AC` → Marco → Teste |

## Convenção de Identificadores

| Prefixo | Significado | Faixa Atual |
| --- | --- | --- |
| `OBJ-XX` | Objetivo estratégico do produto | `OBJ-01` a `OBJ-10` |
| `FR-XXX` | Requisito funcional | `FR-001` a `FR-040` |
| `NFR-XXX` | Requisito não funcional | `NFR-001` a `NFR-014` |
| `BR-XXX` | Regra de negócio determinística | `BR-001` a `BR-024` |
| `UF-X` | Fluxo de utilização (jornada) | `UF-A` a `UF-E` |
| `UC-XX` | Caso de uso detalhado | `UC-01` a `UC-10` |
| `AC-XXX` / `AC-NFR-XX` | Critério de aceite verificável | `AC-001` a `AC-040`, `AC-NFR-01` a `AC-NFR-14` |
| `TC-MATH-XX` | Caso de teste conceitual do motor de avaliação | `TC-MATH-01` a `TC-MATH-08` |
| `DEC-XX` / `PEN-XX` | Decisão registrada / Pendência em aberto | `DEC-01` a `DEC-12`, `PEN-01` a `PEN-04` |
