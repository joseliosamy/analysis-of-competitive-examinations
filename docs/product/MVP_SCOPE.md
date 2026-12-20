# Definição de Escopo do MVP (MoSCoW) — `MVP_SCOPE.md`

## 1. Critérios da Metodologia MoSCoW

- **Must Have (Obrigatório no MVP):** Sem este item, o produto não entrega sua proposta central de diagnóstico de desempenho ou viola requisitos de segurança/integridade.
- **Should Have (Importante):** Eleva significativamente a experiência e a prevenção de erros operacionais; deve entrar ainda no ciclo inicial se o prazo comportar, ou imediatamente após a primeira versão funcional.
- **Could Have (Desejável):** Agrega valor relevante, porém pode aguardar estabilização do núcleo sem prejudicar a utilidade do MVP.
- **Won't Have Now (Fora do Escopo Inicial):** Explicitamente excluído do MVP para evitar *scope creep*, custos prematuros ou complexidade desnecessária.

---

## 2. Classificação Completa do Escopo

### 2.1. Must Have — Obrigatório para o MVP

| # | Capacidade | Requisitos Associados | Justificativa |
| --- | --- | --- | --- |
| 1 | Autenticação, sessões seguras e isolamento de dados por usuário (`user_id`) | `FR-001`, `FR-002`, `FR-003`, `NFR-006`, `NFR-008` | Protege dados privados do candidato e prepara o produto para múltiplos usuários desde o dia 1. |
| 2 | Gerenciamento completo de provas e simulados (CRUD, origem, estado, regras de pontuação) | `FR-005`, `FR-006`, `FR-007`, `FR-008` | Entidade raiz sem a qual não existe análise nem histórico. |
| 3 | Cadastro e visualização de questões (Múltipla Escolha configurável + Certo/Errado) | `FR-010`, `FR-011`, `FR-013` | Cobre os dois formatos dominantes dos concursos públicos brasileiros sem limitar alternativas a 5 opções. |
| 4 | Distinção rigorosa entre Correta, Incorreta, Em branco, Anulada e Pendente | `FR-011`, `FR-013`, `FR-015` | Evita distorções estatísticas críticas (campo ausente ≠ em branco ≠ anulada). |
| 5 | Motor de avaliação no backend com regras configuráveis e políticas de anulação | `FR-015`, `FR-016`, `FR-017` | Garante exatidão matemática e independência da IA externa. |
| 6 | Taxonomia dinâmica de matérias, assuntos e subassuntos com profundidade ilimitada | `FR-019`, `FR-020`, `FR-021`, `FR-022` | Diferencial central do produto frente a planilhas rígidas de 2 ou 3 níveis. |
| 7 | Importação JSON (arquivo ou cola) com validação backend, prévia, resolução de categorias desconhecidas e persistência transacional | `FR-025`, `FR-026`, `FR-027`, `FR-028`, `FR-029` | Canal principal de alimentação do MVP sem custo de APIs de IA e sem corromper o banco. |
| 8 | Edição controlada de resposta, gabarito, anulação ou classificação com recálculo automático | `FR-012` | Essencial para retificações pós-gabarito definitivo e correção de eventuais falhas da IA externa. |
| 9 | Dashboard geral com KPIs matemáticos, evolução temporal e ranking de matérias | `FR-031`, `FR-033` | Entrega a resposta imediata às perguntas estratégicas do candidato. |
| 10 | Painéis expansíveis por matéria com detalhamento hierárquico recursivo (roll-up sem dupla contagem) | `FR-032` | Permite diagnosticar dificuldades exatas até o último nível do edital. |
| 11 | Histórico de provas e comparação de desempenho entre provas (percentuais, `p.p.` e pontuação líquida) | `FR-034`, `FR-035` | Permite medir progresso real entre simulados de formatos distintos. |
| 12 | Busca e filtros combinados (prova, período, concurso, banca, matéria, assunto/subassunto, resultado) | `FR-037`, `FR-038`, `FR-039` | Essencial para navegar e auditar o desempenho conforme o volume de provas cresce. |
| 13 | Responsividade (Desktop, Tablet, Mobile) e estados completos de UI | `FR-034`, `NFR-004`, `NFR-005` | Garante usabilidade real tanto na importação em desktop quanto na consulta mobile. |

---

### 2.2. Should Have — Importante (Alta Prioridade Pós-Núcleo)

| # | Capacidade | Requisitos Associados | Justificativa |
| --- | --- | --- | --- |
| 1 | Histórico auditável detalhado de alterações em gabaritos, respostas e taxonomia (`audit_logs`) | `FR-014`, `NFR-011` | Fortalece a confiabilidade histórica após retificações da banca; o recálculo automático já está no Must Have. |
| 2 | Pesos diferenciados por matéria ou questão dentro da mesma prova | `FR-018` | Muito útil em concursos com Conhecimentos Básicos (peso 1) vs Específicos (peso 2); suportado no modelo desde o início. |
| 3 | Identificação dedicada de categorias sem questões associadas e painel de questões não classificadas | `FR-023` | Ajuda na higiene da taxonomia e no fechamento de lacunas de classificação. |
| 4 | Botão interno para copiar Prompt Mestre e exportar a taxonomia atual do usuário para a IA externa | `FR-030` | Reduz drasticamente erros de formatação e duplicidade semântica nos JSONs gerados externamente. |
| 5 | Painel dedicado de erros recorrentes e priorização ponderada de revisão ("Onde estudar agora") | `FR-036` | Eleva o valor pedagógico transformando estatísticas em plano de ação imediato. |
| 6 | Preferências de perfil e presets salvos de regras de pontuação (ex.: preset Cebraspe, preset FGV) | `FR-004` | Acelera cadastros recorrentes de simulados da mesma banca. |

---

### 2.3. Could Have — Desejável para Evoluções Futuras

| # | Capacidade | Requisitos Associados | Justificativa |
| --- | --- | --- | --- |
| 1 | Múltiplas tentativas/reaplicação da mesma prova ao longo do tempo | `FR-009` | Útil para refazer simulados antigos; o banco já pode ser modelado com `exam_attempts` para habilitar sem refatoração. |
| 2 | Classificações secundárias multi-assunto por questão | `FR-024` | Refina questões interdisciplinares; o MVP opera com classificação principal garantindo simplicidade e zero dupla contagem. |
| 3 | Exportação de relatórios analíticos (CSV, JSON de backup e resumo imprimível/PDF) | `FR-040` | Conveniência para revisão offline ou compartilhamento com mentores. |

---

### 2.4. Won't Have Now — Explicitamente Fora do MVP

| # | Capacidade Excluída | Motivo da Exclusão |
| --- | --- | --- |
| 1 | **Integração direta com APIs de IA (Gemini, OpenAI, Anthropic)** | Decisão explícita de produto: evita custos variáveis de tokens, gestão de chaves de API e latência/instabilidade de LLMs no MVP; o fluxo externo via JSON já resolve a necessidade. |
| 2 | **Questões discursivas / redação** | Auditoria do Marco 0 confirmou ausência de implementação prévia; avaliação discursiva exige critérios subjetivos/rubricas completamente distintos do motor objetivo. |
| 3 | **Recursos colaborativos, turmas, equipes, rankings públicos ou gestão institucional** | O produto nasce focado no uso individual privado; multi-tenancy garante isolamento, não colaboração social. |
| 4 | **Motor de busca externo dedicado (Elasticsearch / Algolia / Meilisearch)** | PostgreSQL (FTS em português + `pg_trgm`) atende plenamente o volume do MVP sem custo adicional de infraestrutura. |
| 5 | **OCR / extração direta de PDFs de provas na plataforma** | Complexidade elevada de layout de provas em PDF; o usuário já pode submeter PDFs diretamente ao ChatGPT/Gemini para gerar o JSON padronizado. |
| 6 | **Cronômetro de resolução online / ambiente de realização de simulado ao vivo** | O foco do MVP é a **análise pós-prova e diagnóstico de aprendizagem**, não substituir plataformas de aplicação de simulados. |
| 7 | **Aplicativo móvel nativo (iOS/Android)** | A aplicação web responsiva (390px+) cobre integralmente o acesso móvel no MVP. |
