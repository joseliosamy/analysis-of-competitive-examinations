# Design Tokens — `DESIGN_TOKENS.md`

Todos os tokens abaixo serão declarados como CSS Custom Properties e mapeados no Tailwind CSS.

## 1. Tokens de Cor (Light Mode Padrão & Dark Mode Opcional)

| Token Semântico | Light Mode (Padrão) | Dark Mode (Opcional) | Uso |
| --- | --- | --- | --- |
| `--bg-canvas` | `#F8FAFC` | `#0B1120` | Fundo principal da aplicação |
| `--bg-surface` | `#FFFFFF` | `#111827` | Cards, tabelas, modais, sidebar |
| `--bg-surface-subtle` | `#F1F5F9` | `#1E293B` | Cabeçalhos de tabela, hovers sutis, áreas secundárias |
| `--border-subtle` | `#E2E8F0` | `#1F2937` | Divisórias, bordas de cards e linhas de tabela |
| `--border-strong` | `#CBD5E1` | `#334155` | Inputs, controles interativos, foco secundário |
| `--text-primary` | `#0F172A` | `#F8FAFC` | Títulos, KPIs, conteúdo principal (contraste > 15:1) |
| `--text-secondary` | `#475569` | `#94A3B8` | Subtítulos, labels, metadados (contraste ≥ 6:1) |
| `--text-muted` | `#64748B` | `#64748B` | Placeholders, legendas auxiliares (contraste ≥ 4.5:1) |
| `--brand-primary` | `#1D4ED8` | `#3B82F6` | Ação primária, links ativos, série principal de gráfico |
| `--brand-primary-hover` | `#1E40AF` | `#2563EB` | Hover da ação primária |
| `--brand-primary-soft` | `#EFF6FF` | `#1E3A8A33` | Fundo suave de item ativo na sidebar |
| `--brand-secondary` | `#0F766E` | `#2DD4BF` | Série secundária de gráficos (ex.: Precisão %) |
| `--focus-ring` | `#2563EB` | `#60A5FA` | Anel de foco acessível (`2px`) |

### Cores Semânticas de Avaliação e Status (Contraste AA Verificado)

| Token Semântico | Light (Texto / Fundo) | Dark (Texto / Fundo) | Significado |
| --- | --- | --- | --- |
| `--status-correct` | `#047857` / `#ECFDF5` | `#34D399` / `#064E3B40` | Questão Correta / Evolução positiva (`+p.p.`) |
| `--status-incorrect` | `#BE123C` / `#FFF1F2` | `#FB7185` / `#88133740` | Questão Incorreta / Regressão (`-p.p.`) / Erro destrutivo |
| `--status-blank` | `#475569` / `#F1F5F9` | `#CBD5E1` / `#33415560` | Questão Em Branco (abstenção) |
| `--status-void` | `#4338CA` / `#EEF2FF` | `#A5B4FC` / `#312E8150` | Questão Anulada (`VOID`) |
| `--status-pending` | `#B45309` / `#FFFBEB` | `#FBBF24` / `#78350F40` | Questão Pendente / Inconsistência / Aviso |

---

## 2. Escala Tipográfica

- **Famílias:** `--font-sans: 'Inter', system-ui, sans-serif` | `--font-mono: 'JetBrains Mono', monospace`.

| Token | Tamanho / Line-Height | Peso | Uso |
| --- | --- | --- | --- |
| `--text-kpi` | `28px / 34px` (`1.75rem`) | `700` | Valor principal de `MetricCard` (sempre `tabular-nums`) |
| `--text-h1` | `24px / 32px` (`1.5rem`) | `600` | Título da página |
| `--text-h2` | `18px / 26px` (`1.125rem`) | `600` | Título de seção / card analítico |
| `--text-h3` | `15px / 22px` (`0.9375rem`) | `600` | Nome de matéria no painel / subtítulo |
| `--text-body` | `14px / 20px` (`0.875rem`) | `400` | Texto padrão, células de tabela, nós da árvore |
| `--text-small` | `12px / 16px` (`0.75rem`) | `500` | Badges, breadcrumbs, rótulos de eixos, metadados |

---

## 3. Espaçamento, Bordas, Raios, Sombras e Tamanhos

- **Escala de Espaçamento (base `4px`):** `4px (1)`, `8px (2)`, `12px (3)`, `16px (4)`, `20px (5)`, `24px (6)`, `32px (8)`, `40px (10)`, `48px (12)`.
- **Border Radius:** `--radius-sm: 6px` (botões, badges, inputs), `--radius-md: 8px` (cards, tabelas), `--radius-lg: 12px` (modais, drawers), `--radius-full: 9999px` (pills/barras).
- **Bordas:** `--border-width: 1px` padrão; `--border-active: 2px` para estados selecionados/foco.
- **Sombras:** `--shadow-none` (cards em repouso), `--shadow-sm: 0 1px 2px rgba(15,23,42,0.06)` (dropdowns/tooltips), `--shadow-lg: 0 10px 25px rgba(15,23,42,0.12)` (modais/drawers).
- **Tamanhos de Controles:** Altura padrão `40px` (`h-10`) em desktop e mínimo `44px` de área clicável em touch/mobile (`sm: 32px`, `md: 40px`, `lg: 44px`).

---

## 4. Breakpoints Oficiais

| Token | Largura | Referência de Inspeção |
| --- | --- | --- |
| `base` (Mobile) | `< 640px` | **`390px`** (obrigatório) |
| `sm` (Mobile grande) | `>= 640px` | `640px` |
| `md` (Tablet) | `>= 768px` | **`768px`** (obrigatório) |
| `lg` (Desktop compacto) | `>= 1024px` | `1024px` |
| `xl` (Desktop padrão) | `>= 1280px` | **`1440px`** (obrigatório) |
| `2xl` (Widescreen) | `>= 1536px` | Container máximo `1440px` centralizado para manter legibilidade |
