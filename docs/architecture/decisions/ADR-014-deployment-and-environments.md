# ADR-014: Estratégia de Deploy, Ambientes e Banco de Produção

- **Status:** Aceita
- **Data:** 2026-12-20

## 1. Contexto
O projeto será versionado no GitHub, hospedado na Vercel e conectado ao Neon PostgreSQL, com desenvolvimento inicial em ambiente Windows.

## 2. Problema
Garantir deploys seguros, isolamento entre ambientes Local/Preview/Produção, migrations sem downtime e proteção contra divergências de ambiente local (Node `v26` vs LTS).

## 3. Alternativas Avaliadas
1. **Deploy manual direto em produção compartilhando um único banco Neon entre dev e prod.**
2. **Pipeline GitHub → GitHub Actions CI → Vercel (Preview por PR + Production em `main`) integrado ao Neon Branching (`dev`, `preview`, `production`) com separação estrita `DATABASE_URL` (pooled) vs `DATABASE_URL_UNPOOLED` (migrations).**

## 4. Decisão
Adotar a **Alternativa 2** (`DEVOPS_ARCHITECTURE.md`) com proteção de branch `main`, proibição de `force push`, `.nvmrc` fixado em Node `22 LTS` e migrations Expand-and-Contract via `drizzle-kit migrate`.

## 5. Justificativa
- Zero risco de desenvolvedor ou PR acidentalmente corromper dados de produção.
- Permite inspecionar visualmente cada PR em URL real de Preview na Vercel antes do merge.
- PITR e backups automáticos do Neon asseguram recuperação confiável sem operação manual de infraestrutura.

## 6. Consequências
- Requer configuração inicial das variáveis de ambiente por escopo (*Development*, *Preview*, *Production*) no painel da Vercel e secrets do GitHub Actions.

## 7. Riscos
- Aplicação de migration destrutiva acidental em produção. **Mitigação:** revisão obrigatória dos arquivos SQL gerados pelo `drizzle-kit` no PR e adoção estrita do padrão Expand-and-Contract.
