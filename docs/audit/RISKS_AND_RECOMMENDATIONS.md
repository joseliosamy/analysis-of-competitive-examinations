# Riscos e Recomendações Arquiteturais — `RISKS_AND_RECOMMENDATIONS.md`

## 1. Matriz de Riscos Consolidada

| Categoria | Risco | Probabilidade | Impacto | Mitigação Recomendada |
| --- | --- | --- | --- | --- |
| **Produto / Dados** | **Fragmentação da taxonomia por inconsistência da IA externa:** ChatGPT/Gemini gerarem nomes ligeiramente diferentes a cada prova (*"Benefícios em Espécie"* vs *"Benefícios previdenciários em espécie"*), degradando o dashboard | Alta | Alto | 1) Prompt Mestre rigoroso com lista exportável dos assuntos já existentes do usuário ("Copiar minha taxonomia atual para o prompt"); 2) Detecção de similaridade na prévia de importação com remapeamento em 1 clique; 3) Funcionalidade de **Mesclar (Merge) assuntos** na tela de taxonomia |
| **Domínio / Confiança** | **Divergência de regras de pontuação entre bancas:** Aplicar regra simples de `% = acertos / total` sem distinguir Cebraspe (penalização), pesos por disciplina ou política de anulada faz a nota do sistema divergir da nota real do concurso | Alta | Alto | Modelar `ScoringConfig` flexível desde o Marco 2 com presets prontos (*Padrão 1pt*, *Cebraspe C/E -1*, *Pesos por Matéria*) e exibir simultaneamente **Nota Líquida**, **Aproveitamento Geral** e **Precisão nas Respondidas** |
| **Dados / Integridade** | **Corrupção ou ciclo na árvore hierárquica:** Exclusões em cascata apagarem questões históricas ou movimentações criarem ciclos infinitos em CTEs recursivas | Média | Alto | `ON DELETE RESTRICT` em `parent_id`, `CHECK (id <> parent_id)`, validação transacional anti-ciclo antes de qualquer `move`, e operações explícitas de Merge/Reassign/Archive |
| **Infraestrutura** | **Incompatibilidade de versão Node (`v26.15.1` local vs LTS na Vercel) e esgotamento de pool no Neon** | Média | Médio | Fixar Node LTS compatível com a Vercel (`.nvmrc` + `engines.node`) e separar `DATABASE_URL` (pooled) de `DIRECT_URL` (migrations) desde o primeiro dia |
| **Segurança** | **Vazamento de segredos ou falha multi-tenant (IDOR):** Commit acidental de `.env` pela ausência atual de `.gitignore` ou query sem filtro `user_id` | Média | Crítico | `.gitignore` no commit inicial, `import 'server-only'`, repositório sempre parametrizado por `userId` vindo da sessão, testes de integração validando isolamento entre usuários |
| **UX / Escalabilidade** | **Sobrecarga visual em árvores profundas (6+ níveis) no mobile (`390px`)** | Alta | Médio | Limitar indentação visual em telas pequenas com breadcrumb de contexto + drill-down progressivo (navegação por nível em mobile e árvore expansível em desktop) |
| **Escopo (Scope Creep)** | **Tentar construir editor manual complexo ou integração de IA antes de estabilizar o fluxo JSON → Dashboard** | Média | Alto | Manter disciplina rígida de MVP: priorizar o fluxo estrela **Prompt Mestre → Importação JSON → Prévia → Taxonomia Dinâmica → Dashboard Analítico** |

---

## 2. Decisões Arquiteturais Recomendadas (ADRs Pré-Marco 1)

Antes de escrever a primeira linha de código no Marco 1, recomenda-se formalizar estas 6 decisões:

### ADR-01: Stack Full-Stack e Infraestrutura
- **Decisão:** Next.js (App Router, TypeScript strict) + Tailwind CSS + shadcn/ui + **Neon PostgreSQL** + **Drizzle ORM** + hospedagem **Vercel**.
- **Motivo:** Máxima aderência a SQL avançado (CTEs recursivas, `pg_trgm`, transações), zero fricção de deploy na Vercel e tipagem ponta a ponta.

### ADR-02: Estratégia da Hierarquia Dinâmica de Taxonomia
- **Decisão:** Tabela `subjects` para o nível raiz de matérias + tabela `taxonomy_nodes` com `parent_id` autorreferenciado (`ON DELETE RESTRICT`, `UNIQUE NULLS NOT DISTINCT`) + tabela auxiliar `taxonomy_closure(ancestor_id, descendant_id, depth)` mantida transacionalmente.
- **Motivo:** Permite profundidade realmente ilimitada, garante integridade referencial nativa e entrega agregações bottom-up instantâneas sem queries N+1.

### ADR-03: Separação entre Questão da Prova e Tentativa do Candidato
- **Decisão:** Modelar `exams` + `questions` separados de `exam_attempts` + `question_responses`.
- **Motivo:** Permite no futuro que o candidato refaça o mesmo simulado meses depois e compare sua própria evolução na mesma prova, sem reescrever o schema.

### ADR-04: Contrato JSON Versionado (`schemaVersion: "1.0"`) e Fluxo Sem API de IA
- **Decisão:** Definir um contrato JSON oficial validado por Zod no servidor, acompanhado de um Prompt Mestre copiável dentro da própria aplicação (incluindo opção de exportar a árvore atual de assuntos do usuário para melhorar a consistência da IA externa).
- **Motivo:** Garante alta qualidade dos dados ingeridos sem introduzir custos nem complexidade de APIs de IA no MVP.

### ADR-05: Estratégia de Autenticação
- **Decisão:** Adotar **Auth.js (NextAuth v5)** ou **Better Auth** persistindo usuários/sessões diretamente no Neon PostgreSQL (ou **Clerk** se o time priorizar zero tempo de implementação de telas de login/recuperação de senha).
- **Motivo:** Manter `users.id` como FK confiável para todo o isolamento multi-tenant do banco.

### ADR-06: Política de Qualidade e Inspeção Contínua
- **Decisão:** Toda regra do Assessment Engine e do Taxonomy Roll-up deve nascer em `src/domain/` com testes unitários Vitest obrigatórios no CI, e toda entrega de UI deve passar por inspeção real no navegador em `1440px`, `768px` e `390px`.
