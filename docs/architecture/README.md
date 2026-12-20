# Arquitetura de Software e Engenharia — Marco 2

Este diretório contém o projeto técnico completo da plataforma **Análise de Provas e Simulados de Concursos Públicos**, derivado diretamente da auditoria do Marco 0 ([docs/audit/README.md](../audit/README.md)) e da especificação funcional do Marco 1 ([docs/product/README.md](../product/README.md)).

## Estado de Referência e Verificação Visual

- **Estado real do repositório:** Continua em estado greenfield (apenas documentação em `docs/audit/` e `docs/product/`, sem aplicação web ou servidor local executável). Por esse motivo, a inspeção visual de aplicação existente (Seção 22 do Marco 2) não pôde ser executada nesta etapa e permanece vinculada ao Marco de Implementação 1 (Fundação Técnica).
- **Decisões pendentes do Marco 1 encerradas:** `PEN-01` (Better Auth — `ADR-012`), `PEN-02` (Drizzle ORM — `ADR-004`), `PEN-03` (Retenção de `raw_payload` JSONB — `ADR-008`) e `PEN-04` (Landing page pública em `/` + `noindex` nas rotas privadas — `ADR-012`).

## Índice de Documentos de Arquitetura

| Documento | Foco |
| --- | --- |
| [ARCHITECTURE_OVERVIEW.md](./ARCHITECTURE_OVERVIEW.md) | Visão geral, monólito modular, stack fechada, resolução de divergências e princípios |
| [SYSTEM_CONTEXT.md](./SYSTEM_CONTEXT.md) | Diagrama C4 Nível 1 (Contexto do sistema, IA externa fora da fronteira, Vercel, Neon, GitHub) |
| [CONTAINER_ARCHITECTURE.md](./CONTAINER_ARCHITECTURE.md) | Diagrama C4 Nível 2 (Contêineres da aplicação e fluxo entre camadas) |
| [MODULE_BOUNDARIES.md](./MODULE_BOUNDARIES.md) | Diagrama C4 Nível 3, os 9 módulos funcionais, serviços e fronteiras de responsabilidade |
| [DOMAIN_MODEL.md](./DOMAIN_MODEL.md) | Modelo de domínio, agregados, invariantes e reconciliação terminológica |
| [DATA_MODEL.md](./DATA_MODEL.md) | Modelo lógico completo, dicionário de dados, constraints, índices e justificativa de entidades |
| [ER_DIAGRAM.md](./ER_DIAGRAM.md) | Diagrama ER (Mermaid), cardinalidades e políticas de exclusão |
| [TAXONOMY_ARCHITECTURE.md](./TAXONOMY_ARCHITECTURE.md) | Árvore de profundidade ilimitada (`subjects`, `topic_nodes`, `topic_node_closure`), anti-ciclo, homônimos e roll-up |
| [QUESTION_BANK_ARCHITECTURE.md](./QUESTION_BANK_ARCHITECTURE.md) | Modelagem de provas, questões, alternativas dinâmicas e distinção `BLANK` vs `MISSING` |
| [ASSESSMENT_ENGINE_ARCHITECTURE.md](./ASSESSMENT_ENGINE_ARCHITECTURE.md) | Motor de avaliação puro, estados `CORRECT/INCORRECT/BLANK/VOID/PENDING`, regras e reprocessamento |
| [ANALYTICS_ARCHITECTURE.md](./ANALYTICS_ARCHITECTURE.md) | Consolidação hierárquica, anti-duplicidade, comparabilidade e busca PostgreSQL |
| [IMPORT_ARCHITECTURE.md](./IMPORT_ARCHITECTURE.md) | Pipeline técnico de importação JSON, 9 camadas de validação, idempotência e rastreabilidade |
| [API_CONTRACTS.md](./API_CONTRACTS.md) | Contratos de comunicação (Server Components, Server Actions e Route Handlers) |
| [SECURITY_ARCHITECTURE.md](./SECURITY_ARCHITECTURE.md) | Autenticação, autorização, isolamento `user_id`, proteção de JSON, headers e privacidade/SEO |
| [PERFORMANCE_ARCHITECTURE.md](./PERFORMANCE_ARCHITECTURE.md) | Metas, RSC vs Client, paginação, bulk inserts, índices e estratégia de otimização |
| [DEVOPS_ARCHITECTURE.md](./DEVOPS_ARCHITECTURE.md) | Ambientes Local/Preview/Produção, GitHub → Vercel → Neon, env vars e migrations |
| [TEST_ARCHITECTURE.md](./TEST_ARCHITECTURE.md) | Pirâmide de testes (Vitest, Integração SQL, Playwright E2E e Visual `/browser`) |
| [IMPLEMENTATION_ROADMAP.md](./IMPLEMENTATION_ROADMAP.md) | Plano completo dos 9 marcos de implementação com pré-requisitos, entregas, testes e DoD |

## Registros de Decisões Arquiteturais (ADRs)

Ver pasta [decisions/](./decisions/): `ADR-001` a `ADR-014`.

## Documentação Complementar de UX/UI e Design System

Ver [docs/ux/README.md](../ux/README.md).
