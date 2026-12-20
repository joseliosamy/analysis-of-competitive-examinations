# Especificação de Comportamento Responsivo — `RESPONSIVE_BEHAVIOR.md`

A plataforma é projetada com estratégia *mobile-friendly / desktop-power* garantindo utilidade plena (nunca apenas encolhimento de tela) nos três viewports obrigatórios (`1440px`, `768px`, `390px`) e nas larguras intermediárias (`1024px`, `1280px`).

---

## 1. Matriz de Adaptação por Breakpoint

| Elemento | Desktop (`1440px` / `>= 1280px`) | Tablet (`768px` / `768px–1279px`) | Mobile (`390px` / `< 768px`) |
| --- | --- | --- | --- |
| **Sidebar / Navegação** | Sidebar fixa à esquerda (`248px`, recolhível para `72px`) + conteúdo centralizado até `1440px`. | Drawer lateral recolhido por padrão (acionado via botão menu no header `64px`); espaço total ao conteúdo. | Drawer lateral sobreposto + barra inferior opcional com 4 atalhos rápidos (*Dashboard*, *Matérias*, *Provas*, *Importar*). |
| **Cards de KPI (`MetricCard`)** | Grid de 4 colunas (`grid-cols-4 gap-4`). | Grid de 2 colunas (`grid-cols-2 gap-4`). | Grid de 2 colunas compactas para KPIs curtos ou 1 coluna empilhada (`gap-3`) evitando corte de números. |
| **Gráficos (`ChartContainer`)** | Grade 2 colunas (`7/5` com ranking ao lado), legenda lateral/superior e eixos completos. | Largura total empilhada; rótulos de datas rotacionados ou abreviados (`DD/MM`). | Largura total (`height: 240px`), redução automática de ticks no eixo X, tooltip acionado por toque e botão *"Ver tabela"* sempre visível. |
| **Tabelas (`Table`)** | Tabela completa com todas as colunas visíveis e ações inline. | Tabela com colunas secundárias ocultas ou scroll horizontal contido com 1ª coluna fixa (`sticky left-0`). | Transformação para **Cards empilhados** (em `/exams` e `/exams/[id]` questões) ou tabela comparativa com coluna de matéria fixa + scroll horizontal suave. |
| **Árvore Hierárquica (`TaxonomyTree`)** | Indentação visual progressiva (`20px` por nível) com guias verticais sutis; suporta 6+ níveis com colunas de contadores alinhadas à direita. | Indentação compacta (`16px` por nível) exibindo métricas principais (`Questões` e `%`) e detalhes no tooltip/expansão. | **Modo Drill-down com Breadcrumb:** a partir do 2º nível, tocar em um assunto foca aquele nível ocupando 100% da largura com breadcrumb clicável no topo (*Previdenciário > Benefícios > ...*), eliminando estrangulamento horizontal mesmo em 8 níveis! |
| **Filtros (`FilterBar`)** | Controles inline em 1 linha com badges removíveis abaixo. | 2 linhas organizadas ou popover de filtros adicionais. | Botão único *"Filtros (N ativos)"* abrindo **Drawer inferior/lateral** com aplicação em lote, mantendo badges resumidos visíveis. |
| **Formulários (Provas / Importação)** | Grid 2 colunas para metadados e prévia lado a lado com resolução de categorias em tabela. | Grid 2 colunas para campos curtos; prévia empilhada. | 1 coluna vertical com botões de ação fixos/acessíveis, área de toque mínima `44×44px` e cards individuais para cada categoria desconhecida na importação. |
| **Modais e Drawers (`Dialog`)** | Modal centralizado (`max-w-lg` / `max-w-2xl`) ou Drawer lateral direito (`480px`) para edição de questão. | Modal centralizado com margem `24px` ou Drawer `420px`. | Sheet/tela cheia (`100dvh` com rolagem interna e cabeçalho/rodapé fixos) para formulários longos. |

---

## 2. Regra de Validação Obrigatória
Em todas as telas e nas 3 larguras (`1440px`, `768px`, `390px`), `document.documentElement.scrollWidth <= window.innerWidth` deve ser verdadeiro (zero overflow horizontal acidental da página).
