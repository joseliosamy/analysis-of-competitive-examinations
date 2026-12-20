# Matriz de Funcionalidades — `FUNCTIONALITY_MATRIX.md`

## Legenda de Classificação

- **Implementada e funcional:** Código completo, integrado à persistência e verificado em execução.
- **Parcialmente implementada:** Parte do fluxo existe, mas faltam integrações ou regras essenciais.
- **Implementada, mas com defeitos:** Código presente com falhas funcionais comprovadas.
- **Apenas visual:** Interface estática/mockada sem lógica real ou persistência.
- **Inexistente:** Não há código, rota, componente ou serviço implementado no repositório.
- **Não foi possível verificar:** Código existe, porém impedido de verificação em execução.

---

## 1. Auditoria de Interface (Seção 5.1)

| Elemento de Interface | Status Atual | Evidência Factual | Marco Previsto |
| --- | --- | --- | --- |
| Tela inicial / Landing | **Inexistente** | Repositório com 0 arquivos (`git ls-files` vazio) | Marco 1 |
| Dashboard geral | **Inexistente** | Sem rotas, componentes ou dados | Marco 3 |
| Navegação global | **Inexistente** | Sem layout ou roteamento | Marco 1 |
| Sidebar responsiva | **Inexistente** | Sem shell de aplicativo | Marco 1 |
| Menus e navegação de conta | **Inexistente** | Sem autenticação ou layout | Marco 1 |
| Formulários (provas, questões, filtros) | **Inexistente** | Sem componentes de formulário | Marco 2 |
| Tabelas (provas, questões, comparativos) | **Inexistente** | Sem biblioteca/componentes de tabela | Marco 2–3 |
| Cards de KPI / indicadores | **Inexistente** | Sem componentes de métricas | Marco 3 |
| Gráficos (evolução, barras, comparativos) | **Inexistente** | Sem biblioteca de visualização | Marco 3 |
| Modais / Drawers (confirmação, edição, merge) | **Inexistente** | Sem design system instalado | Marco 1–2 |
| Componentes reutilizáveis (Design System) | **Inexistente** | Sem `src/components/ui` ou tokens | Marco 1 |
| Estados de carregamento (Skeletons/Spinners) | **Inexistente** | Sem páginas ou Suspense | Marco 1–3 |
| Estados vazios (Empty States educativos) | **Inexistente** | Sem fluxo de onboarding/empty state | Marco 2–3 |
| Mensagens de erro e validação | **Inexistente** | Sem tratamento de erros de UI | Marco 1–2 |
| Responsividade (1440px / 768px / 390px) | **Inexistente** | Sem interface renderizável | Marco 1–4 |

---

## 2. Auditoria de Funcionalidades de Negócio (Seção 5.2)

| Funcionalidade | Status Atual | Evidência Factual | Marco Previsto |
| --- | --- | --- | --- |
| Cadastro e gerenciamento de provas/simulados | **Inexistente** | Sem schema, API ou telas | Marco 2 |
| Cadastro e edição de questões | **Inexistente** | Sem Question Bank implementado | Marco 2 |
| Importação de arquivos JSON (upload/cola + prévia + confirmação) | **Inexistente** | Sem contrato Zod, parser ou fluxo UI | Marco 2 |
| Cadastro e gestão de matérias | **Inexistente** | Sem tabelas ou rotas de matérias | Marco 2 |
| Cadastro de assuntos e subassuntos | **Inexistente** | Sem `taxonomy_nodes` | Marco 2 |
| Gerenciamento de hierarquia dinâmica (profundidade ilimitada, mover, mesclar) | **Inexistente** | Sem árvore ou operações de grafo | Marco 2–3 |
| Cadastro de respostas do candidato | **Inexistente** | Sem `exam_attempts` / `question_responses` | Marco 2 |
| Comparação de gabaritos (preliminar/definitivo + anulações) | **Inexistente** | Sem Assessment Engine | Marco 2 |
| Cálculo de desempenho (acertos, erros, brancos, anuladas, penalização por banca) | **Inexistente** | Sem motor de cálculo | Marco 2 |
| Histórico de simulados e evolução temporal | **Inexistente** | Sem queries temporais ou gráficos | Marco 3 |
| Comparação entre provas/simulados | **Inexistente** | Sem módulo comparativo | Marco 4 |
| Filtros combinados (matéria, subárvore, banca, status, prova) | **Inexistente** | Sem sistema de filtros | Marco 3–4 |
| Pesquisa textual no banco de questões e assuntos | **Inexistente** | Sem busca FTS/trigram ou UI | Marco 4 |
| Relatórios e exportação / revisão priorizada | **Inexistente** | Sem módulo de relatórios | Marco 4–5 |

---

## 3. Resumo Quantitativo

- **Total de itens avaliados:** 29 (15 de interface + 14 funcionais).
- **Implementados e funcionais:** 0 (0%).
- **Parcialmente implementados / Apenas visual / Com defeitos:** 0 (0%).
- **Inexistentes:** 29 (100%).
