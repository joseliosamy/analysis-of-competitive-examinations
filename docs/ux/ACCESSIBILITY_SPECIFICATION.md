# Especificação de Acessibilidade (WCAG 2.2 Nível AA) — `ACCESSIBILITY_SPECIFICATION.md`

A conformidade com **WCAG 2.2 Nível AA** é requisito não funcional obrigatório (`NFR-005`) e parte dos critérios de aceite de interface (`AC-NFR-05`).

---

## 1. Requisitos Obrigatórios por Dimensão

| Dimensão | Especificação Concreta |
| --- | --- |
| **Contraste de Cores** | Texto normal (`< 18px`): mínimo **4.5:1**; texto grande / valores KPI / ícones e bordas de controles / elementos de gráficos: mínimo **3:1** — verificado tanto no Light Mode quanto no Dark Mode (`DESIGN_TOKENS.md`). |
| **Independência de Cor** | Estados de questão (`CORRECT`, `INCORRECT`, `BLANK`, `VOID`, `PENDING`) e variações (`+p.p.` / `-p.p.`) combinam obrigatoriamente **cor + ícone distinto + texto explícito** (ou sinal `+`/`-`). |
| **Navegação por Teclado** | 100% das ações executáveis sem mouse: `Tab`/`Shift+Tab` com ordem lógica de DOM, `Enter`/`Space` para botões e toggles, `Esc` fechando modais/drawers/popovers com retorno de foco ao gatilho, e link oculto **"Pular para o conteúdo principal"** visível ao focar. |
| **Indicadores de Foco** | Foco sempre visível (`focus-visible:ring-2 ring-[var(--focus-ring)] ring-offset-2`); nunca aplicar `outline: none` sem substituto de alto contraste. |
| **Semântica HTML e Landmarks** | Uso estrito de `<header>`, `<nav aria-label="Navegação principal">`, `<main id="main-content">`, `<h1>` único por página e hierarquia sequencial de headings (`h1` → `h2` → `h3`). |
| **Formulários e Erros** | Todo input vinculado a `<label htmlFor>`; campos obrigatórios sinalizados visualmente e via `aria-required="true"`; erros vinculados com `aria-invalid="true"` + `aria-describedby` + texto claro explicando **como corrigir** (nunca apenas borda vermelha). |
| **Árvore Expansível (`TaxonomyTree`)** | Implementação aderente ao padrão WAI-ARIA TreeView (`role="tree"`, `role="treeitem"`, `aria-expanded`, `aria-level`, `aria-setsize`, `aria-posinset`): seta direita expande, seta esquerda recolhe/sobe ao pai, setas cima/baixo navegam entre nós visíveis. |
| **Gráficos Acessíveis** | Todo `ChartContainer` possui `role="region"` com `aria-label` descritivo, resumo textual dos destaques e botão **"Ver dados em tabela"** exibindo os mesmos pontos em `<table>` semântica legível por leitores de tela. |
| **Movimento Reduzido e Alvos de Toque** | Animações de skeleton/expansão respeitam `@media (prefers-reduced-motion: reduce)`; alvos interativos atendem mínimo `24×24px` (WCAG 2.2 AA) e recomendação `44×44px` em touch/mobile. |
| **Feedback Dinâmico** | Toasts e atualizações assíncronas de filtros/prévia anunciados via `aria-live="polite"` (ou `"assertive"` apenas para erros bloqueantes críticos). |
