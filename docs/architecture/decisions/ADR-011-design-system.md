# ADR-011: Estratégia de Design System e Tema Visual

- **Status:** Aceita
- **Data:** 2026-12-20

## 1. Contexto
A plataforma exibe alta densidade informacional (tabelas, gráficos, árvores hierárquicas profundas e badges de resultado) em desktop (`1440px`), tablet (`768px`) e smartphone (`390px`), com exigência de acessibilidade WCAG 2.2 AA (`NFR-005`).

## 2. Problema
Escolher a base do Design System e decidir sobre modo claro vs modo escuro sem comprometer legibilidade analítica nem atrasar o MVP.

## 3. Alternativas Avaliadas
1. **Biblioteca fechada opinativa (MUI / Ant Design).**
2. **Tailwind CSS + shadcn/ui (primitivos Radix UI) + Design Tokens semânticos em CSS Variables**, com **Modo Claro (Light Mode) como padrão primário** e tokens preparados desde o início para **Modo Escuro (Dark Mode) opcional**.

## 4. Decisão
Adotar a **Alternativa 2** (`DESIGN_SYSTEM.md` e `DESIGN_TOKENS.md`).

## 5. Justificativa
- Componentes copiados no repositório (`src/components/ui`) garantem controle total de markup, teclado e ARIA para componentes críticos como `TaxonomyTree` e `SubjectPerformancePanel`.
- **Light Mode como padrão** oferece melhor legibilidade em longas sessões de leitura de enunciados, tabelas densas e gráficos analíticos; manter todos os tokens via variáveis CSS semânticas (`--surface-*`, `--text-*`, `--status-*`) habilita o **Dark Mode opcional** (via alternador em Configurações / preferência do sistema) com esforço mínimo e contraste AA garantido em ambos os temas.
- Números utilizam `font-variant-numeric: tabular-nums` para alinhamento perfeito em tabelas e comparativos.

## 6. Consequências
- Estilos inline ad-hoc e cores hardcoded (ex.: `bg-green-500` solto) são proibidos; toda UI consome tokens semânticos.

## 7. Riscos
- Contraste insuficiente em modo escuro se tokens forem improvisados. **Mitigação:** definir pares verificados de contraste ≥ 4.5:1 em `DESIGN_TOKENS.md` e validar com `axe-core`.
