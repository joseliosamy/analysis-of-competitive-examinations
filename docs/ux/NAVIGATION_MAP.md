# Mapa de Navegação — `NAVIGATION_MAP.md`

## 1. Diagrama do Mapa de Navegação

```mermaid
flowchart LR
    PUB["/ (Landing Publica)"] --> LOGIN["/login e /register"]
    LOGIN --> DASH["/dashboard\n(Dashboard Geral)"]

    subgraph APP_SHELL["Navegacao Principal (Sidebar / Drawer)"]
        DASH
        SUBJ["/subjects\n(Analise por Materia)"]
        EXAMS["/exams\n(Provas e Simulados)"]
        IMP["/imports\n(Importar Analise JSON)"]
        HIST["/history\n(Historico e Comparacao)"]
        TAX["/taxonomy\n(Taxonomia)"]
        SET["/settings\n(Configuracoes)"]
    end

    DASH -->|"Clique em materia"| SUBJ
    DASH -->|"Acao primaria"| IMP
    SUBJ -->|"Drill-down materia"| SUBJ_DET["/subjects/[id]\n(Arvore e Questoes)"]
    EXAMS -->|"Abrir prova"| EXAM_DET["/exams/[id]\n(Detalhe, Questoes e Edicao)"]
    EXAMS -->|"Nova prova (Modal/Form)"| EXAM_DET
    IMP -->|"Apos confirmacao ACID"| EXAM_DET
    HIST -->|"Selecionar 2-4 provas"| COMP["/history/compare\n(Comparador Lado a Lado)"]
    HIST -->|"Abrir prova"| EXAM_DET
    TAX -->|"Consultar questoes do no"| SUBJ_DET
```

---

## 2. Elementos Estruturais de Navegação

| Elemento | Comportamento Especificado |
| --- | --- |
| **Navegação Lateral (Sidebar)** | Fixa à esquerda em desktop (`248px` expandida, recolhível para `72px` com tooltips). Agrupa 7 itens na ordem de frequência: *Dashboard*, *Matérias e Assuntos*, *Provas*, *Importar Análise* (com destaque sutil de ação), *Histórico e Comparação*, *Taxonomia* e *Configurações* no rodapé junto ao menu do usuário (Logout). |
| **Cabeçalho Superior (Top Header)** | Altura fixa `64px`; contém botão de menu (tablet/mobile), `Breadcrumb` contextual, `SearchInput` global (atalho `/` ou `Ctrl+K` abrindo busca rápida de provas, assuntos e questões) e atalho rápido *"Importar JSON"*. |
| **Breadcrumbs** | Obrigatórios em todas as subpáginas (`/exams/[id]`, `/subjects/[id]`, `/history/compare`) e dentro de ramos profundos da árvore em mobile (`Direito Previdenciário > Benefícios > ... > Salário-família`). |
| **Filtros Globais (`FilterBar`)** | Presentes em `/dashboard`, `/subjects` e `/history`. Sincronizados com `searchParams` da URL para permitir recarregamento e navegação Voltar/Avançar sem perda de contexto. Exibem badges dos filtros ativos com botão *"Limpar filtros"*. |
| **Modais e Drawers Contextuais** | Usados para ações focadas sem perder a posição na lista/árvore: criar/editar prova rápida, editar questão controlada (`UF-E` em Drawer lateral direito mantendo contexto da prova), mover/mesclar categoria, confirmação destrutiva de exclusão de prova (`UC-10`). |
| **Estados de Navegação** | Item ativo destacado por fundo suave + borda lateral primária + `aria-current="page"`; durante transições de rota, barra sutil de progresso no topo e skeletons no conteúdo preservam o shell estável. |
