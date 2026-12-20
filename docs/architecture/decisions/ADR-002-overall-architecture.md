# ADR-002: Arquitetura Geral (Monólito Modular)

- **Status:** Aceita
- **Data:** 2026-12-20

## 1. Contexto
A plataforma integra gestão de provas, questões, taxonomia hierárquica, ingestão JSON, motor de avaliação e analytics sob forte necessidade de consistência transacional ACID.

## 2. Problema
Definir se a aplicação deve ser construída como monólito modular unificado no Next.js ou separada em serviços distribuídos (frontend separado + microsserviços).

## 3. Alternativas Avaliadas
1. **Monólito Modular em camadas dentro do Next.js App Router** (com núcleo de domínio puro desacoplado).
2. **Frontend SPA + Backend REST separado.**
3. **Arquitetura de Microsserviços (Exam Service, Taxonomy Service, Analytics Service).**

## 4. Decisão
Adotar **Monólito Modular em Camadas** dentro do Next.js App Router (`ADR-002`).

## 5. Justificativa
- Operações centrais (importação JSON criando categorias + prova + questões + classificações) exigem transações ACID em banco único (`NFR-010`).
- Elimina latência de rede entre serviços, duplicação de contratos, complexidade de deploy e custos de infraestrutura prematuros.
- Mantém fronteiras claras por módulo caso algum componente (ex.: processamento assíncrono em larga escala) precise ser extraído no futuro.

## 6. Consequências
- Deploy atômico único na Vercel e facilidade de testes de integração.
- Necessidade de disciplina rigorosa para não vazar regras de domínio em componentes React ou acessar o banco diretamente da UI.

## 7. Riscos
- Acoplamento acidental entre módulos à medida que o código cresce. **Mitigação:** regras explícitas em `MODULE_BOUNDARIES.md` e revisão contínua de fronteiras de imports.
