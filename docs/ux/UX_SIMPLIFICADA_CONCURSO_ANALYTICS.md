# UX e Arquitetura de Informação Simplificada — Concurso Analytics

## Navegação Principal (Navbar)

- **Marca:** `Concurso Analytics` (link para `/provas`)
- **3 itens principais:**
  1. `Minhas Provas` (`/provas`) — unifica lista de provas, histórico e evolução cronológica.
  2. `Desempenho` (`/desempenho`) — visão consolidada com gráfico único de distribuição e árvore expansível `Matéria → Assunto → Subassunto`.
  3. `Notas de Corte` (`/notas-de-corte`) — consulta complementar de referências históricas verificadas.
- **CTA primário:** `+ Adicionar Prova` (`/provas/nova`) — fluxo guiado em 3 etapas (`1. Dados e Materiais`, `2. Conferência`, `3. Resultado`).
- **Menu do usuário:** `Minha Conta` (`/conta`) e `Sair`.

## Redirecionamentos de Compatibilidade

| Rota legada | Destino atual |
| --- | --- |
| `/dashboard` | `/desempenho` |
| `/exams`, `/history` | `/provas` |
| `/exams/[examId]`, `/history/[examId]` | `/provas/[id]` |
| `/history/compare` | `/provas?tab=evolucao` |
| `/imports` | `/provas/nova` |
| `/simulator` | `/notas-de-corte` (preserva `?examId=...`) |
| `/settings` | `/conta` |
| `/taxonomy` | `/desempenho` |

## Camada de Formatação Humana

Centralizada em `src/lib/human-formatters.ts`, traduzindo valores internos de banco/motor para português natural (`TRUE`/`FALSE` → `Certo`/`Errado`, regras de pontuação, políticas de anulação e status de prova) sem alterar os contratos de persistência.
