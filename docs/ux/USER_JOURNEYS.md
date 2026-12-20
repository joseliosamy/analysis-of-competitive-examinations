# Jornadas de Experiência do Usuário — `USER_JOURNEYS.md`

## 1. Jornada 1 — Primeiro Acesso e Onboarding (Estado Zero)
- **Cenário:** Candidato cria conta pela primeira vez e entra em um dashboard vazio.
- **Experiência desejada:** Em vez de gráficos vazios ou números zerados confusos, o usuário encontra um `EmptyState` estruturado em 3 passos claros: *(1) Copie o Prompt Mestre para sua IA externa → (2) Importe o JSON da sua última prova → (3) Veja seu diagnóstico por matéria e subassunto*, com dois botões diretos: **"Importar primeira análise (JSON)"** (primário) e **"Cadastrar prova manualmente"** (secundário).

## 2. Jornada 2 — Ciclo Pós-Simulado (Importação JSON → Diagnóstico Imediato)
- **Cenário:** Candidato realizou um simulado Cebraspe de 120 questões no domingo, gerou o JSON externamente e entra no app no desktop.
- **Experiência desejada:**
  1. Clica em *"Importar Análise"* na sidebar, arrasta o `.json` (ou cola o texto) e vincula/cria a prova com regra `+1/-1`.
  2. Em < 2 s vê a prévia: resumo de acertos, erros, brancos, anuladas e nota líquida preliminar, além de um card destacado mostrando 4 assuntos novos sugeridos pela IA (2 com sugestão de categoria similar existente para remapeamento em 1 clique).
  3. Resolve os 4 itens em segundos, clica em *"Confirmar Importação"* e cai direto na tela do simulado recém-analisado com link imediato para comparar com o simulado anterior.

## 3. Jornada 3 — Investigação Profunda de Dificuldades ("Onde estudar hoje?")
- **Cenário:** Na terça-feira, antes de iniciar o bloco de estudos (inclusive no tablet ou celular), o candidato abre o Dashboard.
- **Experiência desejada:**
  1. Bate o olho no card *"Matérias com Maior Dificuldade"* e vê *Direito Previdenciário (52,4%)*.
  2. Clica para expandir *Direito Previdenciário* → *Benefícios (48,0%)* → *Benefícios em espécie (41,2%)* → *Salário-família (25,0% — 2/8)* → *Requisitos para concessão (0% — 0/4)*.
  3. Em 4 cliques (sem sair do contexto e sem confusão visual), abre exatamente as 4 questões erradas de *Requisitos para concessão* com seus comentários e revisa o conteúdo com foco cirúrgico.

## 4. Jornada 4 — Retificação Pós-Gabarito Definitivo
- **Cenário:** A banca publica o gabarito definitivo alterando a questão #37 e anulando a questão #82.
- **Experiência desejada:**
  1. Candidato abre a prova no histórico, pesquisa `#37` e abre o drawer de edição controlada.
  2. Altera o gabarito oficial, informa *"Gabarito definitivo banca"*, salva e vê um toast discreto confirmando o recálculo da nota e do aproveitamento; repete para anular `#82`.
  3. O histórico da prova mostra o selo *"Corrigida"* e a linha do tempo de auditoria mantém transparente exatamente o que mudou.
