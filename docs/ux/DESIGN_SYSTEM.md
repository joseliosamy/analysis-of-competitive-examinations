# Especificação do Design System — `DESIGN_SYSTEM.md`

## 1. Arquitetura do Design System

O Design System é construído sobre **Tailwind CSS** + **shadcn/ui (primitivos Radix UI)** + **CSS Custom Properties semânticas** (`src/styles/tokens.css`), garantindo propriedade total do código dos componentes, consistência visual entre páginas e acessibilidade nativa (WCAG 2.2 AA).

### Estrutura em 3 Camadas
1. **Camada 1 — Design Tokens (`DESIGN_TOKENS.md`):** Variáveis CSS de cor, tipografia, espaçamento, bordas, raios, sombras e z-index. Nenhuma página define cores hexadecimais avulsas.
2. **Camada 2 — Primitivos UI (`src/components/ui/*`):** Componentes genéricos reutilizáveis (Button, Input, Select, Dialog, Table, Tabs, Badge, Skeleton, Toast, etc.) com variantes gerenciadas via `class-variance-authority` (`cva`).
3. **Camada 3 — Componentes Compostos de Domínio (`src/components/domain/*` e `src/components/charts/*`):** `MetricCard`, `FilterBar`, `ChartContainer`, `TaxonomyTree`, `SubjectPerformancePanel`, `SearchInput`, compondo estritamente os primitivos da Camada 2.

---

## 2. Regras de Consistência Obrigatórias

- **Foco universal:** Todos os elementos interativos compartilham o mesmo anel de foco visível (`outline-none ring-2 ring-[var(--focus-ring)] ring-offset-2`).
- **Estados uniformes:** Todos os componentes interativos definem explicitamente `default`, `hover`, `active`, `focus-visible`, `disabled` (`opacity-50 pointer-events-none`) e, quando assíncronos, `loading` (mantendo largura estável para evitar layout shift).
- **Números analíticos:** Todo componente que exibe percentuais, contagens ou pontuações aplica classe utilitária `tabular-nums`.
- **Feedback semântico:** Resultados de questão (`CORRECT`, `INCORRECT`, `BLANK`, `VOID`, `PENDING`) sempre utilizam o mesmo componente `OutcomeBadge` combinando token semântico + ícone `lucide-react` + rótulo textual.
- **Zero estilo improvisado:** Proibido criar tabelas, modais ou alertas customizados por página fora do inventário oficial (`COMPONENT_INVENTORY.md`).
