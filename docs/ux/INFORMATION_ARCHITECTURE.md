# Arquitetura da Informação — `INFORMATION_ARCHITECTURE.md`

## 1. Modelo Mental do Usuário (Candidato a Concursos)

A organização das informações reflete o ciclo real de estudo orientado por diagnóstico em 4 perguntas progressivas:

1. **Panorâmica ("Como estou hoje?")** → **Dashboard (`/dashboard`)**: KPIs globais, evolução temporal, matérias críticas e prioridades imediatas.
2. **Alimentação ("Acabei de fazer um simulado")** → **Importar Análise (`/imports`)** e **Provas (`/exams`)**: entrada guiada sem atrito, validação transparente e confirmação segura.
3. **Investigação Profunda ("Onde exatamente estou errando?")** → **Matérias e Assuntos (`/subjects`)** e **Taxonomia (`/taxonomy`)**: painéis expansíveis recursivos até o último nível + reorganização/merge de assuntos.
4. **Evolução ("Estou melhorando de verdade?")** → **Histórico e Comparação (`/history`)**: linha do tempo de provas e comparação lado a lado com deltas em `p.p.`.

---

## 2. Taxonomia de Páginas e Hierarquia de Conteúdo

```text
Plataforma
├── Area Publica (public)
│   ├── /                      Apresentacao enxuta do produto + CTA Entrar/Criar conta
│   ├── /login                 Autenticacao
│   └── /register              Cadastro de conta
└── Area Privada Autenticada (app - noindex, nofollow)
    ├── /dashboard             Tela 1 — Dashboard Geral
    ├── /subjects              Tela 2 — Analise por Materia (Arvore Recursiva)
    │   └── /subjects/[id]     Detalhe da Materia + Arvore + Questoes filtradas
    ├── /exams                 Tela 3 — Provas e Simulados (Listagem + CRUD)
    │   └── /exams/[id]        Detalhe da Prova (KPIs, Materias, Questoes, Edicao, Auditoria)
    ├── /imports               Tela 4 — Importar Analise JSON (Assistente + Historico de Lotes)
    ├── /history               Tela 5 — Historico e Comparacao de Provas
    │   └── /history/compare   Comparador lado a lado (2 a 4 provas)
    ├── /taxonomy              Tela 6 — Gerenciamento da Taxonomia Dinamica
    └── /settings              Tela 7 — Configuracoes (Perfil, Tema, Presets de Pontuacao)
```

---

## 3. Hierarquia Visual de Informação em Cada Tela

Em todas as telas analíticas, o conteúdo segue uma leitura consistente em **3 camadas verticais**:
1. **Camada 1 — Contexto e Controle (Topo):** Título da página, breadcrumb (quando em subpágina), ação primária única (ex.: *"Importar JSON"* ou *"Nova Prova"*) e `FilterBar` compacta sincronizada na URL.
2. **Camada 2 — Síntese Quantitativa (Meio Superior):** Faixa de `MetricCard`s (máximo 4–6 KPIs por linha no desktop) com números tabulares (`tabular-nums`) e variações claras.
3. **Camada 3 — Exploração Detalhada (Corpo Principal):** Gráficos analíticos, `SubjectPerformancePanel`, `TaxonomyTree` expansível ou tabela paginada de provas/questões com drill-down contextual.
