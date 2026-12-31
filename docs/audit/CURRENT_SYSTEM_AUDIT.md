# Auditoria de arquitetura e produto do Concurso Analytics

**Base auditada** · Aplicação `ec87dec`, acervo GitOps `be5e4b7` e cópia local do coletor em `services/local-ingestor/`. Esta auditoria atualiza o diagnóstico inicial do Marco 0, preservado como registro histórico.

## 1. O que é o sistema

O Concurso Analytics reúne três jornadas. O candidato importa uma prova e descobre onde errou, pratica questões em cadernos personalizados e usa notas de corte anteriores como referência. Em paralelo, um operador pode alimentar o acervo compartilhado a partir de provas e gabaritos históricos. O painel administrativo controla a operação, consulta telemetria e permite revisar classificações sugeridas.

O **público principal** é o concurseiro individual que resolve provas anteriores ou simulados e quer saber o que estudar a seguir. A proposta é especialmente adequada a quem compara desempenho em bancas com regras diferentes, como provas de certo ou errado com penalização. O **público secundário** é o operador do acervo e administrador da plataforma. A organização por usuário suporta contas independentes. A inspeção encontrou comentários comunitários, porém não identificou jornadas de turmas, mentorias ou acompanhamento institucional.

### Como as partes se conectam

| Parte | Responsabilidade e ligação |
| --- | --- |
| Aplicação Next.js | Interface React, sessão Better Auth, APIs, cálculo, cadernos, simulador, administração e telemetria. Drizzle/Neon guarda estado. PGlite permite desenvolvimento e testes isolados. |
| Extrator FastAPI | Lê PDFs, gabaritos e folhas de marcação. O processamento web usa o worker HTTP e o coletor reaproveita parsers locais. R2 recebe uploads e mídias conforme configuração. |
| Coletor Python no Windows | Descobre arquivos e links, pareia prova/gabarito, extrai, classifica, aplica critérios de qualidade e prepara publicação. Mantém estado no SQLite e arquivos no data lake. Um agente local consome comandos do painel. |
| Acervo GitOps | Versiona JSON de provas, schema e manifestos. GitHub Actions envia registros à API interna da aplicação. O checkout local contém cinco JSONs versionados, quatro Cebraspe e um FGV. Esse total descreve o Git inspecionado. |
| Serviços externos | Gemini para classificação, recuperação ou comentários conforme fluxo. OCR.space pode auxiliar o OCR. Vercel, Neon, R2 e o hospedador do extrator são dependências operacionais distintas. |

Fontes do projeto. [README](../../README.md), [arquitetura modular](../architecture/ARCHITECTURE_OVERVIEW.md), [visão original](../product/PRODUCT_VISION.md), [UX atual](../ux/UX_SIMPLIFICADA_CONCURSO_ANALYTICS.md), [automação do acervo](../architecture/AUTOMATION_STRATEGY.md).

## 2. Inventário funcional

Os estados indicam a melhor evidência obtida. **Navegador** significa que a jornada ou tela foi exercitada localmente. **Testes** significa que há cobertura executada de serviço, contrato ou integração com dependências simuladas. **Código** indica implementação inspecionada com resultado dependente de dados, configuração ou integração externa. A validação consolidada está na seção 7.

| Nº | Função | O que faz e evidência |
| --- | --- | --- |
| 01 | Página inicial | Apresenta o produto, as trilhas de uso e os acessos a login e cadastro. Navegador. |
| 02 | Cadastro | Cria uma conta de candidato, inicia sessão e abre Minhas Provas. Navegador. |
| 03 | Login, sessão e saída | Autentica por e-mail/senha, mantém sessão por cookie e permite encerrá-la. Protege rotas privadas e administrativas. Navegador e testes. |
| 04 | Recuperação de senha | Aceita uma solicitação e fornece resposta uniforme. O envio e a jornada de redefinição estão incompletos. |
| 05 | Minha Conta e tema | Mostra o e-mail, permite alterar o nome de exibição e oferece alternância claro/escuro na interface. Tela validada, demais ações inspecionadas. |
| 06 | Minhas Provas | Lista o histórico pessoal, permite busca, ordenação, seleção de prova, edição de metadados e exclusão. Navegador e testes. |
| 07 | Evolução | Mostra uma série por prova. A aba aparece a partir de duas provas. O comparador dedicado foi substituído por esse destino. Código e testes do serviço de histórico. |
| 08 | Adicionar por JSON | Fornece prompt para IA externa, aceita arquivo ou texto, confere estrutura, exibe prévia, trata aviso de duplicidade, grava prova e solicita avaliação. Navegador e testes. |
| 09 | Adicionar por PDF | Recebe caderno, gabarito opcional conforme modo e respostas por folha, texto ou preenchimento manual. Exibe andamento, executa extração e permite revisão. Navegador para entrada e testes para processamento. |
| 10 | Extração e recuperação | Identifica questões, alternativas, gabaritos e materiais. Tenta texto nativo, OCR/detecção de marcações e recuperação com IA conforme a origem e a configuração. Testes com lacunas no coletor. |
| 11 | Revisão da prova processada | Revisa questões, textos vinculados, gabarito, caderno, respostas, classificação e bloqueios de importação. Exporta rascunho em JSON v2 e confirma gravação. Testes. |
| 12 | Resultado de uma prova | Mostra visão geral, matérias e revisão questão por questão. Atribui estados de acerto, erro, branco, anulação ou pendência. Testes e navegação em cenário sintético. |
| 13 | Edição de resposta, gabarito e regra | Altera resposta dada, corrige gabarito, ajusta pontuação, permite recalcular e preserva snapshots nos serviços históricos. Testes. |
| 14 | Motor de avaliação | Calcula aproveitamento, precisão nas respondidas, pontuação líquida e tratamento de anulação/ausência, com política e pesos aplicáveis. Testes. |
| 15 | Desempenho em provas | Agrega provas por matéria, ramo e recorte, com filtros por prova, banca e concurso. Navegador e testes. |
| 16 | Desempenho em questões | Agrega respostas do catálogo/cadernos e permite filtrar a atividade. Navegador e testes. |
| 17 | Taxonomia | Modela matérias e tópicos em árvore, com busca, criação, ordenação, movimentação, restrições de exclusão e prevenção de ciclos no serviço. A antiga tela de manutenção redireciona. Testes e código. |
| 18 | Banco de Questões | Busca e pagina enunciados, aplica filtros e registra resoluções. Cria URL curta por identificador de questão, com compatibilidade para links anteriores. Navegador e testes. |
| 19 | Filtros de caderno | Permite selecionar matéria, assunto, banca, órgão, ano, cargo e outros critérios do catálogo. Combina filtros avançados de formato, resposta, status e histórico do usuário. Navegador e testes. |
| 20 | Prévia e presets | Conta questões que atendem aos critérios, limita quantidade por recorte e salva combinações para reaproveitamento. Testes. |
| 21 | Pastas | Cria e organiza pastas de estudo, permite renomear, agrupar cadernos e consultar desempenho da pasta. Criação, remoção e restauração validadas em fluxo combinado de API e navegador. |
| 22 | Geração de cadernos | Seleciona questões do catálogo e gera caderno único ou série de cadernos sem repetição dentro da geração testada. Testes. |
| 23 | Resolução de caderno | Navega por questões, mostra materiais e alternativas, grava respostas e continua do progresso salvo. O link pode apontar para uma questão dentro do caderno. Testes. |
| 24 | Anotações, favoritos e revisão | Grava estado individual por questão, apresenta resumo do caderno e gera um novo caderno com as erradas. Testes. |
| 25 | Lixeira | Oculta pastas e cadernos excluídos, permite restaurar e oferece remoção definitiva. Recuperação de pasta validada no navegador, remoção definitiva inspecionada. |
| 26 | Comentários da comunidade | Mostra comentários compartilhados, aceita contribuição, voto e operações de edição/exclusão conforme papel/autoria. Testes. |
| 27 | Comentário com IA | Gera explicação da questão, reaproveita comentário salvo e integra consumo ao monitoramento. Testes com provedor simulado. |
| 28 | Notas de corte | Compara nota informada ou de prova com referências históricas por concurso, cargo e localidade conforme dados disponíveis. Mostra ressalvas e origem. Tela no navegador e simulação com dados de teste. |
| 29 | Importação de referência histórica | Valida, pré-visualiza e incorpora dados históricos de concursos e resultados. Há API e importador via CLI. A interface antiga de importação está desconectada. Testes. |
| 30 | Manutenção administrativa | Liga ou desliga o acesso global ou por seção, permite mensagem e preserva a administração. Navegador e testes. |
| 31 | Revisão taxonômica administrativa | Lista, aprova, mescla ou rejeita sugestões de classificação, com trilha de auditoria. Navegador para a aba e testes do serviço. |
| 32 | Uso e limites | Mostra consumo de Gemini, OCR, extrações e armazenamento conforme telemetria disponível. Ajusta limites e incorpora eventos do coletor. Navegador e testes. |
| 33 | Acessos | Conta visualizações e navegação, com agregados por período e página. Navegador e testes. |
| 34 | Governança | Mostra saúde do acervo, contagens, uso do banco, filas e operações de retenção/poda. Navegador e testes. |
| 35 | Controle do coletor | Exibe heartbeat, estado, fila, logs, progresso e pedido de cancelamento das execuções. A execução exige agente local conectado. Tela e testes de protocolo. |
| 36 | Operações do coletor no painel | Enfileira ciclo completo, maratona, processamento em stand-by, reprocessamento de retidas, catálogo de links, varredura da Dropzone, canário, promoção de mídia, reconciliação taxonômica, reativação de fontes e sincronização de snapshot. Código e testes, com agente real não conectado à sessão auditada. |
| 37 | Descoberta e pareamento | Consulta fontes oficiais/agregadores, baixa arquivos, deduplica e encaminha pares ambíguos para revisão. Testes de conectores e de pareamento. |
| 38 | Qualidade da ingestão | Valida estrutura, cobertura, legibilidade, gabarito e integridade dos materiais. Autoaprova, retém ou encaminha para nova tentativa pelo resultado. Dois cenários de extração retidos na validação. |
| 39 | Publicação GitOps | Gera JSON versionado, aciona sincronização e insere ou atualiza dados do catálogo via API interna. Testes locais de contrato e idempotência. |
| 40 | Saúde e compatibilidade | Expõe status da aplicação/DB, `robots.txt`, redirecionamentos legados e links curtos. Navegador, build e testes. |

O recorte tem **28 arquivos de página e 88 handlers de API**. [Inventário de APIs, extrator e CLI](CURRENT_SYSTEM_INVENTORY.md).

## 3. O que está bem resolvido

1. **O domínio de avaliação tem regras explícitas.** O estado ausente continua pendente. Questão em branco e anulada têm significados distintos. O cálculo é centralizado no servidor e há testes de regras ponderadas, consistência analítica, snapshots e denominador zero. [Motor](../../src/modules/assessment/engine.ts), [testes](../../tests/unit/assessment-engine.test.ts).
2. **O monólito modular é adequado ao produto atual.** Sessão, validação, regras e persistência têm fronteiras reconhecíveis. O extrator Python está isolado pelas suas dependências nativas. A análise estática de imports a partir das entradas do App Router não encontrou ciclos. [Módulos](../architecture/MODULE_BOUNDARIES.md), [sessão](../../src/server/auth/session.ts), [extrator](../../services/extractor/app.py).
3. **Há bases sólidas de consistência.** A importação JSON tem prévia e commit transacional, o catálogo GitOps tem atualização idempotente coberta, e a taxonomia tem testes de concorrência e prevenção de ciclos. Há testes de isolamento para provas, pastas, presets e estados individuais. [Importação](../../tests/integration/imports.test.ts), [GitOps](../../tests/integration/internal-ingest-v2.test.ts), [taxonomia](../../tests/integration/taxonomy.test.ts), [isolamento](../../tests/integration/auth-and-isolation.test.ts).
4. **O produto já conecta análise e prática.** Resultados por matéria, filtros combinados, revisão por erros e progresso salvo formam um ciclo de estudo coerente. O simulador tem lógica explícita para ressalvas quando a referência histórica é incompleta ou a prova do usuário é genérica. [Cadernos](../../tests/integration/notebooks-phase-d.test.ts), [simulador](../../src/modules/cutoff-simulator/service.ts).
5. **A automação tem critérios de retenção e revisão.** Casos ambíguos, quarentena de mídia, backoff, observabilidade e deduplicação dão ao operador formas de conter dados ruins. Os dois cenários de regressão ficaram abaixo do limite de publicação na suíte local. [Automação](../architecture/AUTOMATION_STRATEGY.md), [regressão do coletor](../../services/local-ingestor/tests/test_wave2_golden_regression.py#L226).

## 4. Pontos principais por gravidade e urgência

### P0 condicional · Antes de ampliar o acesso ou operar os serviços expostos

1. **Fronteira de privacidade do catálogo compartilhado. Confirmado no código.** O caminho de confirmação de PDF grava enunciados, alternativas, materiais e gabarito do upload em `qb_*`. A consulta principal do banco usa o usuário para buscar o seu progresso, mas não exige proprietário ou uma marca explícita de publicação para o conteúdo. O catálogo comunitário faz sentido para provas públicas, porém um material particular enviado pela mesma entrada pode entrar nesse catálogo. Modele a visibilidade e a publicação de forma explícita. O escopo demonstrado aqui é o conteúdo da prova. As respostas e anotações individuais usam caminhos separados. [Confirmação de PDF](../../src/modules/processing/service.ts#L2342), [consulta do banco](../../src/modules/question-bank/service.ts#L299), [esquema do catálogo](../../src/server/db/schema/question-bank.ts#L122).
2. **Upload local sem vínculo à autorização do item e extrator permissivo sem segredo. Confirmado no código e condicionado à implantação.** No modo `LOCAL`, o endpoint valida sessão e sanitiza a chave, mas não liga a gravação ao job do solicitante nem impõe o limite declarado de bytes no recebimento. No FastAPI, a ausência de `EXTRACTOR_WORKER_SECRET` libera as rotas de extração. Restringir o upload local ao ambiente isolado, validar autorização por objeto e exigir autenticação no worker exposto. Se a credencial administrativa fornecida estiver ativa fora do ambiente de teste, rotacione-a. O teste usou uma conta descartável gerada para a auditoria. [Upload](../../src/app/api/processing-jobs/local-upload/route.ts#L14), [worker](../../services/extractor/app.py#L64).

### P1 · Corrigir nesta rodada, antes de confiar em ingestão contínua

3. **Coletor com regressão real de extração e sem revisão reproduzível no Git. Confirmado.** Em dois cenários da suíte de referência, Cebraspe em duas colunas extraiu 3 de 6 questões, com suspeita de junção na terceira, e PDF misto reteve 2 de 4. A suíte terminou com 71 testes aprovados e 2 falhas, ambas sobre esses cenários. O código do coletor existe no disco, mas está fora do commit web. O checkout separado `D:/dev/local-ingestor` tem apenas `.git` e nenhuma revisão local. Escolher uma origem versionada oficial, fixar a revisão do extrator consumida pelo coletor e exigir a suíte de referência antes de operar maratonas. [Golden suite](../../services/local-ingestor/tests/test_wave2_golden_regression.py#L226), [orquestrador](../../services/local-ingestor/src/local_ingestor/core/orchestrator.py), [roadmap de integridade](../architecture/EXTRACTION_AND_MATERIAL_INTEGRITY_PLAN.md).
4. **Confirmação de PDF pode gravar parcialmente o fluxo. Confirmado no código.** A prova é importada antes de `Promise.all` executar a persistência do catálogo e a avaliação. O job vira `COMMITTED` apenas depois. Uma falha intermediária pode deixar uma prova criada e um job incompleto. O caminho autoriza ignorar o hash duplicado, o que enfraquece a proteção em nova tentativa. Vincular o job de maneira idempotente à prova e tratar persistência, avaliação e retomada como uma operação recuperável. A remoção da folha é programada depois da resposta, mas o booleano de resposta é derivado apenas da existência da chave. Registrar confirmação real da limpeza e prever retenção no armazenamento. [Commit e limpeza](../../src/modules/processing/service.ts#L2313).
5. **O processamento web carece de execução durável. Risco estrutural.** O endpoint `start` aguarda toda a orquestração de extração e classificação. O FastAPI mantém o estado de suas tarefas em memória de processo e usa threads locais. Reinício, escalonamento entre instâncias ou timeout podem interromper o trabalho. O provedor de storage também cai para `.tmp/uploads` se R2 estiver incompleto, mesmo em produção. Exigir configuração válida em produção e mover o trabalho longo para um fluxo com claim, renovação, tentativas e progresso persistido. [Start](../../src/app/api/processing-jobs/[jobId]/start/route.ts#L14), [tarefas do extrator](../../services/extractor/app.py#L52), [seleção de storage](../../src/server/storage/index.ts#L11), [limites da Vercel](https://vercel.com/docs/functions/limitations), [filesystem da Vercel](https://vercel.com/docs/functions/runtimes).
6. **O GitOps pode perder arquivos de sincronização ou correr com entrada mal delimitada. Confirmado no workflow.** O evento de push usa `HEAD~1..HEAD`, que cobre apenas o último commit de um push com vários commits. A execução manual interpola `target_path` diretamente em Bash. Corrigir o intervalo do evento, fazer reconciliação periódica por manifesto, passar o parâmetro via ambiente e aceitar apenas caminhos de JSON dentro de `exams/`. Aplicar a correção ao template e ao repositório efetivo. O mesmo token interno autoriza ingestão, snapshot, controle do agente e poda. Separar credenciais por função reduz o impacto de uma rotação ou exposição. [Workflow do acervo](<D:/dev/concurso-analytics-data/.github/workflows/sync-to-db.yml:35>), [template local](../../services/local-ingestor/repo_template/.github/workflows/sync-to-db.yml#L35), [token interno](../../src/server/security/internal-token.ts#L12), [GitHub Actions](https://docs.github.com/en/actions/concepts/security/script-injections).
7. **A verificação de release falha no estado atual. Confirmado.** O próprio `HEAD`, em cópia limpa, falhou no Prettier com 151 arquivos. O CI exige essa etapa antes de lint, testes e build. O workflow web não executa Playwright nem as suítes Python. Há testes E2E com destinos anteriores à navegação atual. Fazer a separação por tipo de mudança e exigir uma suíte que acompanhe as jornadas em produção. [CI](../../.github/workflows/ci.yml#L27), [configuração E2E](../../playwright.config.ts), [teste de autenticação](../../tests/e2e/auth.spec.ts#L38).

## 5. Pontos secundários por gravidade

### P2 · Próximo ciclo de produto ou manutenção

8. **Recuperação de senha sem entrega real.** O callback só registra a ausência de provedor. O formulário marca sucesso mesmo diante de um HTTP sem sucesso e aponta o retorno a `/login`. Minha Conta oferece apenas a edição do nome. Completar entrega, tela de nova senha e teste ponta a ponta antes de divulgar a recuperação. [Configuração de autenticação](../../src/server/auth/config.ts#L45), [formulário](../../src/components/auth/forgot-password-form.tsx#L25), [perfil](../../src/components/auth/profile-settings-form.tsx).
9. **A UI de importação simplificada ignora decisões taxonômicas previstas.** Ela cria todo ramo desconhecido automaticamente, aceita avisos e abre a prova mesmo se a chamada de avaliação falhar. O serviço ainda aceita mapear para ramo existente ou deixar sem classificar. Oferecer essas escolhas ou aprovar explicitamente a mudança de regra e exibir falhas de avaliação. [Regras](../product/BUSINESS_RULES.md), [importação da UI](../../src/components/provas/adicionar-prova-workspace.tsx#L140), [cobertura do serviço](../../tests/integration/imports.test.ts).
10. **Comparação lado a lado, manutenção manual da árvore e carga histórica perderam a entrada pela interface.** `/history/compare` descarta os IDs e abre Evolução. `/taxonomy` abre Desempenho. `/simulator` abre Notas de Corte, que só integra a simulação. As APIs e os serviços correspondentes merecem decisão de produto. Preserve os aliases consumidos antes de decidir restaurar ou retirar os fluxos antigos. [Comparador](<../../src/app/(app)/history/compare/page.tsx>), [taxonomia](<../../src/app/(app)/taxonomy/page.tsx>), [simulador atual](../../src/components/notas-de-corte/notas-de-corte-workspace.tsx#L158).
11. **O acervo usa dois modelos em produção de código.** Provas e questões legadas convivem com `qb_*`; alguns caminhos têm fallback e a ingestão atualiza ambas as famílias. Isso aumenta o risco de divergência de gabarito, classificação, contagem e exclusão. Definir uma fonte primária por informação e medir consistência antes de retirar qualquer representação. [Fallback](../../src/modules/question-bank/service.ts#L470), [sincronização interna](../../src/modules/imports/internal-ingest-service.ts#L1284).
12. **Ingestão com risco de custo crescente.** O snapshot agrega fingerprints num payload completo, e o ingest transacional ainda faz operações dentro do laço de questões. O código já demonstra persistência em lote no pipeline de PDF, aproveitável como referência. Medir tempos e tamanho do snapshot com volume real e paginar ou sincronizar incrementalmente. [Snapshot](../../src/modules/imports/internal-ingest-service.ts#L363), [insert/update](../../src/modules/imports/internal-ingest-service.ts#L1181), [teste de lote](../../tests/integration/fast-commit-bulk-qb.test.ts).
13. **Health pode aceitar banco não configurado como saudável.** O handler retorna `200` quando o estado do banco é `not_configured`, embora a aplicação privada dependa dele. Distinguir liveness de readiness e verificar dependências de produção sem vazar configuração sensível. [Health](../../src/app/api/health/route.ts#L7), [estado do banco](../../src/server/db/index.ts#L100).
14. **Depuração e testes de implantação ainda dependem da máquina do operador.** Coletor, SQLite, fontes públicas, políticas de mídia e processos Windows são parte da disponibilidade do acervo. Fixar dependências Python, documentar restore e recuperação e validar publicação, mídias e métricas em Preview com um lote pequeno. O painel aberto localmente comprova a interface e as APIs locais, e a produção ficou fora dos testes.

15. **Gabarito digital curto pode acionar OCR desnecessariamente.** O PDF digital simples de duas respostas foi enviado para OCR antes de o extrator tentar interpretar o texto nativo. Com OCR externo desligado, o job voltou com `422`. Incluindo texto de identificação e mantendo as mesmas respostas, o fluxo extraiu e confirmou as duas questões. Tentar primeiro o parser de gabarito quando há texto nativo legível e avaliar a cobertura antes de recorrer ao OCR. [Extração de gabarito](../../services/extractor/app.py#L685).

16. **O menu da conta fica cortado a 768 px. Confirmado no navegador.** O botão ocupou de `751` a `795 px`, com o centro fora da área clicável do viewport. A página continuava sem rolagem horizontal, por isso o teste de `scrollWidth` passou. Isso dificulta abrir a conta ou sair pelo cabeçalho nessa largura. Ajustar o breakpoint ou compactar a navegação e verificar a área clicável dos controles. [Cabeçalho](../../src/components/layout/app-shell.tsx#L346).

### P3 · Higiene e manutenção programadas

17. **Documentação com múltiplas versões do produto.** A auditoria do Marco 0 descreve um repositório vazio, o README enfatiza JSON e a aplicação hoje inclui PDFs, IA integrada, cadernos e acervo público compartilhado entre contas. Também há dois pares de ADRs com números repetidos, `011` e `012`. Manter um mapa atual e marcar a documentação antiga como histórica. [Marco 0](README.md), [README](../../README.md), [ADRs](../architecture/decisions).
18. **As abas administrativas têm lacunas de acessibilidade.** Elas clicam e persistem nas três larguras testadas. A implementação de `role="tab"` não liga as abas a painéis identificados nem implementa navegação por setas. Falta verificar a conformidade WCAG de forma abrangente. [Abas](../../src/components/admin/admin-panel-tabs.tsx#L74).
19. **Ambientes gerados estão misturados ao código.** Git e Prettier percorrem conteúdo do PoC e do ambiente virtual do coletor. Isso infla o inventário e pode causar inclusão acidental de milhares de arquivos. Ignorar ambientes, logs e metadados gerados de forma explícita, preservando fixtures e fontes. [Gitignore](../../.gitignore), [Prettierignore](../../.prettierignore).

## 6. Pontos sem ligação e material removível

### 6.1. Código desconectado da aplicação

O grafo de imports estáticos e dinâmicos percorreu 339 módulos TS/JS em `src` a partir de 132 entradas do App Router. Encontrou **21 arquivos sem caminho até as entradas web, scripts ou testes rastreados**, além de **7 alcançados apenas por scripts ou testes**. A análise considera o commit da aplicação e a convenção de entradas do Next.js. Chamadas externas por URL e usos manuais de CLI requerem verificação separada.

| Grupo | Arquivos sem ligação | Decisão sugerida |
| --- | --- | --- |
| Navegação e autenticação antigas | `components/layout/app-navbar.tsx`, `components/auth/logout-button.tsx` | Candidatos diretos. `AppShell` responde pela navegação atual. |
| Dashboard antigo | `dashboard-workspace.tsx`, `dashboard-taxonomy-explorer.tsx` | Candidatos. Separar `subject-accuracy-chart.tsx`, alcançado pela suíte. |
| Telas antigas de prova | `exams-list-view.tsx`, `exam-assessment-workspace.tsx`, `taxonomy-performance-tree.tsx` | Candidatos após revisar se algum detalhe precisa voltar em `/provas`. |
| Histórico antigo | `history-workspace.tsx`, `history-detail-workspace.tsx`, `history-compare-workspace.tsx`, `history-manage-modals.tsx`, `recurring-difficulties-panel.tsx` | A comparação dedicada e o painel de dificuldades merecem decisão de produto antes da remoção. |
| Importador antigo | `import-workspace.tsx`, `import-history-panel.tsx`, `import-preview-panel.tsx`, `master-prompt-panel.tsx` | Decidir se histórico de importações e resolução manual de categorias serão recuperados. |
| Taxonomia antiga | `taxonomy-manager.tsx`, `taxonomy-modals.tsx`, `taxonomy-tree.tsx` | A tela está desligada. Os endpoints e a administração taxonômica têm outro papel. |
| Simulador antigo | `simulator-workspace.tsx`, `modules/cutoff-simulator/master-prompt.ts` | Decidir sobre a interface de carga histórica antes de retirar os arquivos. |

Nos sete restantes, `package-importer.ts` é utilizado pelo importador histórico de CLI. `extended-engine.ts`, `result.ts`, `modules/exams/repository.ts`, `modules/imports/adapter.ts`, `modules/imports/contract-v2.ts` e `subject-accuracy-chart.tsx` têm cobertura ou consumidores fora da árvore web. Uma futura remoção precisa preservar contratos e retirar testes obsoletos na mesma mudança. Os **88 handlers são pontos de entrada**, inclusive se não aparecerem em um `fetch` da UI. Os aliases de página também continuam sendo entradas válidas para links antigos.

### 6.2. Artefatos regeneráveis e dados a preservar

| Material | Classificação |
| --- | --- |
| `.next/` (~1.192 MiB), `tsconfig.tsbuildinfo`, `.pytest_cache/`, `__pycache__/` | Cache ou saída regenerável. Excluir com processos correspondentes encerrados ou quando um rebuild for aceitável. |
| `playwright-report/`, `test-results/` | Saídas descartáveis depois de reter a evidência necessária. |
| `poc/.venv/` (~281 MiB), `services/local-ingestor/.venv/` (~504 MiB) | Dependências regeneráveis. A primeira foi usada para testar o extrator e a segunda para testar o coletor. Recriar antes de remover se houver tarefa agendada apontando para ela. Havia 9.907 entradas dessas duas pastas visíveis ao Git. |
| `poc/output/`, `*.egg-info/`, logs antigos do worker | Candidatos após verificar origem, retenção e se o conteúdo é a única evidência de uma extração. Metadados `egg-info` vêm da instalação Python. |
| `.data/` (~117 MiB), `.tmp/uploads/`, SQLite/data lake, manifestos e JSONs GitOps | Dados de uso ou recuperação. Confirmar backup e impacto antes de qualquer limpeza. `.tmp/uploads/` pode conter material de job aberto. |
| `poc/fixtures/` | Dependência real de testes Python. Parte da suíte de regressão usa a prova INSS 2016 quando disponível. Versionar fixtures sintéticas ou documentar o provisionamento das reais. |
| Evidências históricas versionadas e migrations | Material de auditoria e histórico de esquema. A existência fora do runtime web é esperada. |

## 7. Validação e rastreabilidade

| Etapa | Resultado |
| --- | --- |
| Inventário e diagnóstico | Conferidos Git, jornadas, fontes, serviços, contratos, pipelines e grafo de imports. |
| ESLint e TypeScript | Aprovados, com Node `26.15.1` da máquina. O CI declara Node 22 LTS. |
| Formatação | Reprovada com 151 arquivos em cópia limpa de `HEAD`, 227 neste checkout quando entram artefatos locais. |
| Vitest | 60 arquivos e 209 testes no total. Na primeira execução, 202 passaram e 7 ficaram sem executar por timeout de hooks em quatro arquivos. Na repetição isolada com um worker, os quatro arquivos e os sete testes passaram. |
| Build de produção | Aprovado em cópia isolada de `HEAD`, com Next.js 16.5.3. |
| Extrator FastAPI | 52 testes aprovados, com um aviso de depreciação de dependência do cliente de testes. |
| Coletor Python | 71 aprovados e 2 falhas. A suíte de referência teve 13 de 15 cenários aprovados. |
| Playwright do repositório | 24 aprovados e 36 falhas em 60 testes. Houve expectativas de URL e texto de versões anteriores e interrupções ainda no cadastro. O roteiro direcionado usou os destinos e seletores atuais. |
| Navegação direcionada | Chromium local em 1440×900, 768×1024 e 390×844. Home, proteção anônima, login admin, Provas, Adicionar Prova, Questões, Banco, Filtros, Desempenho, Notas de Corte, Conta e cinco abas administrativas. A aba GitOps persistiu ao atualizar. Zero rolagem horizontal e zero erros de console ou rede no roteiro. A captura e o teste da área clicável mostraram o corte do menu da conta a 768 px. |
| Permissões e lixeira | Conta comum criada pelo formulário recebeu `403` na API administrativa. Pasta criada e excluída pela API apareceu na aba de pastas excluídas e foi restaurada pela interface. |
| Importação JSON | Prova sintética colada no formulário atual, prévia exibida, confirmação gravada, avaliação HTTP `200` e tela de resultado carregada. A primeira entrada com campo não previsto pelo schema foi rejeitada na conferência. |
| PDF via API da aplicação | Caderno e gabarito sintéticos, upload local, FastAPI real, resposta digitada, duas questões em `READY_FOR_REVIEW`, confirmação HTTP `200` e dois itens no Banco de Questões. O cenário de gabarito digital curto acionou OCR e retornou `422` no ambiente sem credencial externa. |
| Caderno | Caderno gerado com as duas questões do PDF pela API. A tela do caderno abriu, a primeira resposta foi registrada e o resumo carregou. A resposta correta continuou exibida após atualizar. |
| Limites do ambiente | Banco PGlite isolado, extrator local e classificador mock. Sem conta real, dados de produção, chaves externas, publicação ou comandos do agente real. Nenhuma configuração real de Neon, R2, Gemini, SMTP ou GitHub Actions foi confirmada. |

## 8. Ordem recomendada de entrega

1. **Privacidade e configuração segura.** Definir o que entra no catálogo de contas autenticadas, garantir autorização de uploads e autenticação dos serviços. O aceite exige que material privado permaneça visível ao responsável e que arquivos públicos sejam publicados por ato explícito.
2. **Confiabilidade do pipeline.** Versionar o coletor, corrigir os dois cenários de extração, garantir retomada idempotente e reconciliar o intervalo de sincronização GitOps. O aceite exige retomada após falha intermediária e entrega íntegra de um push com múltiplos commits.
3. **Pipeline de qualidade e jornadas incompletas.** Recuperar a formatação, atualizar a suíte E2E, validar Preview e decidir o destino do comparador, da gestão de taxonomia e da importação histórica. O aceite exige CI verde, testes das jornadas atuais e política de privacidade verificada.
4. **Limpeza controlada.** Enxugar código desligado, ajustar exclusões e remover artefatos recriáveis. O aceite exige build e testes funcionais verdes, com preservação do histórico de migrações.
