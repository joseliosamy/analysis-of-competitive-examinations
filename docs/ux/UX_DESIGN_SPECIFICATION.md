# Especificação de Direção Visual e UX — `UX_DESIGN_SPECIFICATION.md`

## 1. Personalidade Visual e Princípios Estéticos

A identidade visual adota a linguagem de um **SaaS analítico educacional de alta precisão** — sobriedade, clareza tipográfica, respiro visual e protagonismo absoluto dos dados.

- **Prioridade à informação, nunca à ornamentação:** Nada de gradientes chamativos, ilustrações pesadas competindo com gráficos ou cards excessivamente coloridos.
- **Escaneabilidade numérica:** Todos os percentuais, contadores, notas e variações `p.p.` utilizam algarismos tabulares (`font-variant-numeric: tabular-nums`) e alinhamento à direita em tabelas.
- **Semântica acessível (Cor + Ícone + Texto):** Nenhum resultado de questão depende exclusivamente de cor (`NFR-005`):
  - **Correta (`CORRECT`):** Verde Esmeralda (`--status-correct`) + ícone `CheckCircle2` + texto *"Correta"*.
  - **Incorreta (`INCORRECT`):** Vermelho Rosa/Carmesim (`--status-incorrect`) + ícone `XCircle` + texto *"Incorreta"*.
  - **Em branco (`BLANK`):** Âmbar/Ardósia neutro (`--status-blank`) + ícone `MinusCircle` + texto *"Em branco"*.
  - **Anulada (`VOID`):** Índigo/Violeta informativo (`--status-void`) + ícone `Ban` ou `Slash` + texto *"Anulada"*.
  - **Pendente (`PENDING`):** Laranja alerta (`--status-pending`) + ícone `AlertTriangle` + texto *"Pendente"*.

---

## 2. Decisão de Tema: Modo Claro Primário + Modo Escuro Opcional (`ADR-011`)

- **Modo Claro (Light Mode) como padrão:** Fundo neutro muito suave (`#F8FAFC`) com superfícies de cards em branco puro (`#FFFFFF`) e bordas sutis (`#E2E8F0`). Maximiza o conforto visual durante sessões prolongadas de leitura de enunciados, árvores hierárquicas extensas e tabelas comparativas.
- **Modo Escuro (Dark Mode) suportado opcionalmente via tokens:** Candidatos frequentemente estudam à noite; como todos os componentes consomem variáveis CSS semânticas (`DESIGN_TOKENS.md`), oferecer o alternador *Claro / Escuro / Sistema* em Configurações agrega conforto real sem duplicar estilos, respeitando contraste mínimo 4.5:1 em ambos os modos.

---

## 3. Paleta, Tipografia, Elevação e Densidade

- **Cor de Marca (Primária):** Azul Índigo / Cobalto profundo (`#1D4ED8` no light / `#60A5FA` no dark) — transmite rigor acadêmico, confiança e foco analítico, reservado para ações primárias, links ativos e destaque de série principal em gráficos.
- **Tipografia:**
  - Interface e títulos: **`Inter`** (sans-serif geométrica de alta legibilidade em tamanhos pequenos e números).
  - Código JSON, chaves de alternativas e números de questão: **`JetBrains Mono`** (monoespaçada).
- **Bordas e Elevação:** Estética *crisp flat* — separação principal por bordas finas (`1px solid var(--border-subtle)`) e raios moderados (`8px` em cards/inputs, `6px` em botões/badges), utilizando sombras leves apenas em elementos flutuantes (dropdowns, popovers, modais e tooltips).
- **Ícones:** Biblioteca **`lucide-react`** com traço uniforme (`strokeWidth={1.75}`), tamanhos padronizados (`16px` inline/botões, `20px` navegação, `24px` cabeçalhos vazios).
- **Densidade de Informações:** Densidade *confortável-analítica* (padding de card `20px` em desktop / `16px` em mobile, altura de linha de tabela `44px`–`48px`), equilibrando visão ampla de dados sem claustrofobia visual.
