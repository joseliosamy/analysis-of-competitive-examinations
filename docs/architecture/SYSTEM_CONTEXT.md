# Diagrama C4 Nível 1 — Contexto do Sistema (`SYSTEM_CONTEXT.md`)

## 1. Fronteira do Sistema e Atores Externos

Este diagrama representa a plataforma **Análise de Provas e Simulados de Concursos Públicos** em seu ecossistema real de operação e desenvolvimento.

**Ponto fundamental de fronteira:** As ferramentas de inteligência artificial utilizadas pelo candidato (ChatGPT, Gemini ou similares) operam **fora do sistema**, em uma etapa manual de preparação de dados pelo usuário. A plataforma não realiza chamadas de rede para APIs de IA no MVP (`BR-024`).

```mermaid
flowchart LR
    USER["Candidato a Concursos\n(Usuario Web em Desktop, Tablet e Mobile)"]
    EXT_AI["IA Externa\n(ChatGPT, Gemini ou similar)\n[Fora da fronteira da aplicacao]"]

    subgraph SYSTEM["Plataforma de Analise de Provas e Simulados (Vercel)"]
        APP["Aplicacao Web Full-Stack\n(Next.js App Router + Servicos de Dominio)"]
    end

    NEON[("Neon PostgreSQL\n(Banco Relacional Gerenciado\nProducao e Preview Branches)")]
    GITHUB["GitHub\n(Codigo-Fonte, PRs e GitHub Actions CI)"]
    VERCEL_OPS["Vercel Platform\n(Build, Preview/Prod Deploy, Env Vars, Logs)"]

    USER -->|"1. Envia PDF/prova, respostas e gabarito + Prompt Mestre"| EXT_AI
    EXT_AI -->|"2. Retorna arquivo ou texto JSON padronizado"| USER
    USER -->|"3. Acessa via HTTPS: cadastra provas, importa JSON,\nanalisa dashboard, taxonomia e comparacoes"| APP
    APP <-->|"4. Consultas SQL, CTEs e transacoes ACID\n(Pooled Connection TLS)"| NEON
    GITHUB -->|"Dispara CI e deploys automaticos"| VERCEL_OPS
    VERCEL_OPS -->|"Publica build e injeta variaveis seguras"| APP
    VERCEL_OPS -.->|"Sincroniza migrations controladas"| NEON
```

---

## 2. Descrição dos Relacionamentos Externos

| Elemento | Natureza | Interação com a Plataforma |
| --- | --- | --- |
| **Candidato (Usuário)** | Ator humano primário | Interage via navegador em desktop (`1440px`), tablet (`768px`) e smartphone (`390px`) sobre HTTPS com autenticação obrigatória. |
| **IA Externa (ChatGPT / Gemini)** | Ferramenta externa manual | **Nenhuma integração técnica no MVP.** Auxilia o usuário fora da plataforma a transformar provas/gabaritos em um payload JSON aderente ao contrato oficial. |
| **Neon PostgreSQL** | Banco gerenciado externo | Armazena usuários, sessões, provas, questões, taxonomia hierárquica, lotes de importação e eventos de auditoria com backups gerenciados e branching para previews. |
| **Vercel** | Plataforma de hospedagem | Executa SSR, Server Components, Server Actions e Route Handlers, gerencia HTTPS, headers de segurança, variáveis de ambiente e deploy por branch. |
| **GitHub** | Repositório e CI | Hospeda o código-fonte, revisões via PR e pipeline CI (lint, typecheck, Vitest, Playwright, build). |
