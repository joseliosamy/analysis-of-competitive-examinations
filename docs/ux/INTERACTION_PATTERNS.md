# Padrões de Interação — `INTERACTION_PATTERNS.md`

Este documento padroniza comportamentos interativos transversais para garantir previsibilidade em todas as telas da plataforma.

## 1. Feedback de Ações e Mutações
- **Mutações rápidas (criar categoria, renomear, corrigir questão):** Botão entra em estado `loading` desabilitado durante a Server Action → ao concluir, fecha o modal/drawer, exibe `Toast` de confirmação (ex.: *"Gabarito atualizado. Indicadores recalculados."*) e atualiza os dados via `revalidateTag`.
- **Ações destrutivas ou irreversíveis (excluir prova `UC-10`, mesclar categorias `UC-06`):** Sempre exigem `Dialog` de confirmação explícito listando o impacto quantitativo (*"Esta ação removerá a prova e suas 120 questões. Suas matérias e assuntos serão mantidos."*) com botão `destructive` à direita e `Cancelar` em foco seguro inicial.
- **Zero persistência prematura na importação (`UF-B`):** Nenhuma alteração em tabelas de domínio ocorre ao subir/colar o JSON; o usuário navega livremente pela prévia e só persiste ao acionar **"Confirmar Importação"**.

## 2. Padrão de Validação de Formulários
- Validação imediata no cliente (Zod + React Hook Form) ao sair do campo (`onBlur`) ou ao submeter, sempre revalidada definitivamente no backend.
- Erros retornados pelo servidor (`FieldError[]`) são mapeados diretamente para os campos correspondentes + um `Alert` sumário no topo para erros globais ou de conflito (`409`).
- Nunca limpar campos preenchidos pelo usuário quando ocorrer erro de validação ou falha temporária de rede.

## 3. Padrão de Estados Assíncronos e Recuperação (`FR-034`)
| Estado | Padrão Visual | Ação do Usuário |
| --- | --- | --- |
| **Carregamento inicial** | `Skeleton` com proporção fiel ao conteúdo real | Aguarda sem layout shift |
| **Atualização de filtro** | Opacidade sutil (`opacity-70`) sobre dados atuais + indicador discreto | Continua lendo ou ajusta outro filtro |
| **Sem dados cadastrados** | `EmptyState` orientativo com passo a passo | CTA direto (*Importar JSON* / *Nova Prova*) |
| **Filtro sem resultados** | `EmptyState` informando filtros ativos | Botão *"Limpar filtros"* em 1 clique |
| **Dados parciais / pendentes** | `Alert` `warning` não bloqueante no topo | Link filtrando questões `PENDING` ou `UNCLASSIFIED` |
| **Erro de consulta / rede** | `Alert` `error` isolado na seção falha (preservando sidebar e restante da tela) | Botão *"Tentar novamente"* |

## 4. Padrão de Filtros e URL
- Todos os filtros analíticos (`/dashboard`, `/subjects`, `/history`, `/exams`) refletem imediatamente nos `searchParams` da URL (`?board=Cebraspe&from=2026-01-01&subjectId=...`).
- Alterar uma matéria limpa automaticamente o filtro de `topicNodeId` caso o nó anterior pertença a outra matéria (`BR-022`), evitando combinações contraditórias.
- Recarregar a página ou usar o botão Voltar do navegador restaura exatamente o mesmo recorte analítico.
