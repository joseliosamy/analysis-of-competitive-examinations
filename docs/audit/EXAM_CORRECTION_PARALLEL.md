# Continuidade do motor de correção local · Concurso Analytics

**Passagem de trabalho para o Gemini no Antigravity** · Registro de 01/01/2027, conforme o relógio local. Projeto original. Etapa experimental em andamento.

## 1. Instrução pronta para colar na nova sessão

> Continue o motor de correção no projeto original aberto nesta pasta, na branch feat/motor-paralelo. Antes de modificar arquivos, leia AGENTS.md, este relatório em docs/audit/EXAM_CORRECTION_PARALLEL.md e as 28 decisões em docs/architecture/EXAM_CORRECTION_CORPUS_PLAN.md. Preserve todas as alterações locais, inclusive arquivos ainda fora do Git. Não use a reconstrução. Retome pelo item 7 deste documento. Reproduza os resultados atuais, valide a identificação e os pesos com casos que discriminem versões e só então amplie a cobertura. Mantenha a prévia em paralelo e o fluxo padrão disponível. Faça testes apenas em desenvolvimento local. Não envie dados pessoais nem revele segredos. Use comandos npm.cmd no Windows, sem scripts PowerShell. Atualize o plano com as evidências. Não declare o motor concluído com base só nos PDFs cadastrados. Se uma decisão realmente depender de mim, explique em linguagem simples, faça uma pergunta por vez e ofereça três opções com uma recomendação.

## 2. Onde está o trabalho

- Abra no Antigravity a pasta **C:\Users\SnyX\Documents\dev\analysis-of-competitive-examinations**. A pasta das provas é `provas\`, com 30 cadernos e 30 gabaritos de 15 bancas. Consulte [o catálogo](../../provas/CATALOGO.md).
- Branch local `feat/motor-paralelo`, base observada `5de9da7`. **Sem commit desta etapa, sem integração, push ou deploy.** O estado está na pasta de trabalho. Um clone, uma troca de branch ou apenas um patch de `git diff` pode deixar de fora o motor e as provas, pois vários arquivos estão sem rastreamento. Não use comandos de limpeza ou descarte. Não adicione o diretório inteiro ao Git.
- Já existiam alterações em README, autenticação, serviços de processamento, testes, configuração local, extrator antigo e outros arquivos. O script `scripts/dev-local.mjs` e a entrada `dev:local` já existiam localmente. Preserve-os. Confira o diff por arquivo antes de isolar o que pertence ao motor.
- Leia o [plano completo](../architecture/EXAM_CORRECTION_CORPUS_PLAN.md), a [linha de base](EXAM_CORRECTION_CORPUS_BASELINE.md), o [guia local](../architecture/DESENVOLVIMENTO_LOCAL.md) e o [plano anterior](../architecture/EXAM_CORRECTION_LATENCY_PLAN.md). As decisões da entrevista estão consolidadas no primeiro. A instrução atual é trabalhar só no original.

## 3. O que foi feito e o que foi medido

O objetivo é mostrar a **nota de toda a parte objetiva** em até oito segundos. A prévia confere o par de arquivos, lê o gabarito, abre o cartão e calcula a nota sem esperar a transcrição de enunciados ou a classificação de assuntos. A comparação não requer IA quando já existem gabarito e regra confiáveis.

| Verificação | Resultado observado |
| --- | --- |
| PDFs e respostas | 30 pares reconhecidos, 1.890 posições comparadas com as referências de teste, inclusive anuladas |
| Teste local em lote | 30/30, 390 simulações em 3571 ms no lote. Foram 300 simulações com regras de controle e 90 cálculos com regras específicas. Além disso, 30 trocas de gabarito foram recusadas |
| Navegador em 1440 × 900 | 30/30 com nota exibida e conferida, incluindo cartão perfeito e cartão em branco. Mediana de 969,5 ms e máximo de 1980 ms até a primeira nota. Repetição mais lenta de 239 ms |
| Tablet em 768 × 1024 e celular em 390 × 844 | Um par em cada resolução, BCB, com leitura já reutilizável. Primeira nota em 170 e 723 ms, respectivamente. Ambos passaram |
| Navegador, rodada mais recente | 3 testes aprovados. O histórico de provas das contas de teste permaneceu vazio. Sem erro de console, falha inesperada de rede ou rolagem horizontal detectados no trecho monitorado |
| Gabaritos provisórios | ESP-DF, ANVISA 2013 e UFAL. As notas refletem o arquivo enviado e podem mudar |
| Rede externa durante a correção | Nenhuma chamada ao Gemini ou ao OCR.space na prévia. Os editais foram pesquisados separadamente durante o desenvolvimento |

**Limites da medição.** O script de navegador soma a espera desde a seleção do segundo PDF até a disponibilidade do campo e a espera do clique até a exibição dos acertos junto com a nota. Exclui cadastro, navegação, escolha inicial de arquivo e digitação. A repetição troca as respostas sem reenviar os PDFs. O teste de terminal mede um lote em um processo Python. O navegador usa o servidor de desenvolvimento, que pode ter itens em memória. O teste não força nem registra o estado do cache antes de cada envio. O lote verifica a primeira leitura e o reaproveitamento de forma separada. Antes de garantir o prazo em produção, repetir após reiniciar os processos, instrumentar o cache e incluir a gravação real. A primeira rodada tinha uma repetição de 1.098 ms. O reenvio desnecessário de PDFs foi removido.

Os cartões são simulados. Não existem cartões pessoais de referência no conjunto. O teste confere correção objetiva e pontuação calculada, sem certificar aprovação, classificação final, títulos, redações ou extração integral das 1.890 questões. As pontuações esperadas foram calculadas para testes, sem comparação com boletins individuais oficiais. Os PDFs de Agente de Educação Infantil citados em conversa anterior não fazem parte destes 30 pares.

## 4. Como executar no Windows

Use PowerShell ou o terminal do Antigravity, diretamente na pasta original. Não execute arquivos .ps1. Use Node 22 e Python 3.12. Se as dependências Node ainda não estiverem instaladas, execute `npm.cmd install`. Preserve o arquivo de dependências travadas do projeto.

```powershell
Set-Location -LiteralPath 'C:\Users\SnyX\Documents\dev\analysis-of-competitive-examinations'
git status --short --branch
git log -1 --oneline
git remote -v
node --version
npm.cmd --version
curl.exe -s http://localhost:3000/api/health
```

Se o servidor correto já estiver respondendo, reutilize-o. Caso contrário, inicie a aplicação e o extrator com um único comando no terminal 1 e mantenha-o aberto.

```powershell
npm.cmd run dev:local
```

No terminal 2, na mesma pasta, confirme `environment=development`, `checks.database.driver=pglite_local` e `status=connected` no banco antes de qualquer teste que grave dados. O site usa a porta 3000 e o extrator local usa 8000. Não conecte esse teste ao Neon, R2 ou produção. O banco local fica em `.data/pglite-dev-local`. O lançador local define as variáveis dos processos filhos. Não imprima o conteúdo dos arquivos de ambiente.

```powershell
curl.exe -s http://localhost:3000/api/health
npm.cmd run correcao:teste
npm.cmd test -- tests/unit/parallel-score.test.ts
npm.cmd run test:e2e -- tests/e2e/parallel-correction.spec.ts --workers=1 --trace=off --reporter=list
```

Se faltar Chromium, use `npx.cmd playwright install chromium`. O teste visual cria contas fictícias em desenvolvimento. Ele pode ser pulado fora do ambiente local, portanto confirme **3 passed** e verifique se os relatórios foram atualizados. O teste de lote precisa da pasta provas e do Python com as dependências do extrator. Pode rodar sem o servidor web depois da preparação.

**Teste manual.** Acesse [Adicionar prova](http://localhost:3000/provas/nova) com uma conta local. Clique em **Testar correção local** e escolha o caderno e o gabarito do mesmo par. Cole as respostas ou use **Marcar no cartão**. Um traço indica branco e uma interrogação indica pendência. Uma resposta numerada ausente fica pendente. Uma sequência sem números precisa ter o tamanho exato. O cartão admite alternativas A–D, A–E ou C/E conforme a prova. **Voltar à correção padrão** mantém disponível o caminho anterior.

**Exemplo reproduzível sem conta.** Este comando cria em pasta temporária um cartão artificial com 60 respostas em branco e usa o INSS 2012. A expectativa é 60 itens em branco e zero de 60 pontos. Para corrigir outro cartão, troque os três caminhos.

```powershell
node -e "const fs=require('node:fs');fs.mkdirSync('.tmp',{recursive:true});fs.writeFileSync('.tmp/cartao-inss-exemplo.txt','-'.repeat(60))"
npm.cmd run correcao:local -- "provas\03-fcc\2012-inss-tecnico-seguro-social-prova.pdf" "provas\03-fcc\2012-inss-tecnico-seguro-social-gabarito.pdf" ".tmp\cartao-inss-exemplo.txt"
```

## 5. Mapa da implementação

| Arquivo | Responsabilidade |
| --- | --- |
| [package.json](../../package.json) e [CLI](../../scripts/correcao-local.ts) | Comandos de correção individual e teste do catálogo. O teste descobre arquivos terminados em -prova.pdf e procura o par -gabarito.pdf. As referências só entram na modalidade de teste |
| [Dependências](../../services/extractor/requirements.txt) e [leitor do gabarito](../../services/extractor/parallel_key.py) | PDFium lê o texto das primeiras quatro páginas do caderno e as páginas do gabarito. Analisa linhas, colunas, blocos, versões, códigos, pesos e anulações. Usa pdfplumber para reordenar tabelas FCC e pypdf para contornar uma fonte danificada em memória |
| [Processo Python](../../services/extractor/parallel_reader.py) e [catálogo](../../services/extractor/verified_pairs.json) | Confere a impressão digital SHA-256 dos PDFs, inclusive se renomeados. O catálogo identifica arquivos e exceções de versão, cargo ou idioma. Não contém as respostas. A API envia bytes, sem caminhos arbitrários do usuário |
| [Servidor](../../src/server/parallel-reader.ts) | Restringe a desenvolvimento com PGlite. Inicia Python separado, com limite de 25 segundos. Busca primeiro services/extractor/.venv e depois poc/.venv. Reaproveita em memória somente leituras públicas verificadas e descarta falhas. A separação considera a [restrição de concorrência do PDFium](https://pypdfium2.readthedocs.io/en/stable/python_api.html) |
| [Rota](../../src/app/api/processing-jobs/parallel/route.ts) | POST autenticado em /api/processing-jobs/parallel. Valida dois arquivos de até 10 MB cada, retorna os dados do cartão e calcula com as respostas. A correção posterior usa o identificador do par em memória. Se a leitura expirar, devolve 409 e a tela tenta reenviar uma vez. A CLI tem limite próprio de 32 MB por arquivo |
| [Cálculo](../../src/modules/processing/parallel-score.ts) e [regras](../../src/modules/processing/parallel-rules.ts) | Valida a entrada, chama [evaluateExamQuestions](../../src/modules/assessment/engine.ts), preserva casas decimais, diferencia branco, anulação e pendência. Sem regra comprovada ou com resposta pendente a nota fica ausente |
| [Página](../../src/app/(app)/provas/nova/page.tsx), [seletor](../../src/components/provas/adicionar-prova-workspace.tsx) e [prévia](../../src/components/provas/parallel-correction.tsx) | Interface opcional carregada sob demanda. Mostra o cartão, fontes e notas de contexto, cancela pedidos obsoletos e avisa após 8 segundos de espera acumulada |
| [Gabaritos de teste](../../services/extractor/tests/corpus_keys.json) e [pontuações esperadas](../../tests/fixtures/parallel-points.ts) | Referências separadas do motor. Leitura alternativa com pdfplumber e revisão visual de exceções. X indica anulada no gabarito. Nunca copiar essas respostas para o serviço |
| [Testes Python](../../services/extractor/tests/test_parallel_key.py), [unitários](../../tests/unit/parallel-score.test.ts) e [navegador](../../tests/e2e/parallel-correction.spec.ts) | Exercitam ambiguidades, entradas incorretas, versões, pontuações, repetição, cartão parcial e isolamento do histórico |

## 6. Resultado individual da última rodada

Os nomes seguem os arquivos locais. **P** identifica gabarito preliminar reconhecido. A página é a do gabarito. A coluna **Perfeito** mostra a nota renderizada pelo navegador. **Branco** mostra os pontos com todas as respostas em branco, incluindo créditos por anulação. **Duas** é a nota do teste com somente a primeira e a última questões válidas certas, com as demais em branco, arredondada nesta tabela a três casas. **Leitura** já está incluída em **Total**. Os três tempos estão em milissegundos.

| Nº | Par | Itens | Pág. | Perfeito | Branco | Duas | Leitura | Total | Repetição |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 2025-bcb-procap | 40 | 1 | 40 / 40 | 3 | 5 | 1873 | 1980 | 96 |
| 2 | 2025-inss-curso-formacao-3-turma | 120 | 1 | 120 / 120 | 2 | 4 | 868 | 986 | 109 |
| 3 | 2024-tce-pa-auditor-controle-externo-adm-tipo-1 | 100 | 1 | 100 / 100 | 3 | 5 | 852 | 965 | 124 |
| 4 | 2025-mpu-analista-arquivologia-tipo-1 | 80 | 1 | 80 / 80 | 2 | 4 | 1368 | 1492 | 101 |
| 5 | 2010-mpe-rn-agente-administrativo | 50 | 1 | 10 / 10 | 0 | 0,375 | 844 | 946 | 120 |
| 6 | 2012-inss-tecnico-seguro-social | 60 | 1 | 60 / 60 | 0 | 2 | 856 | 967 | 106 |
| 7 | 2013-tj-sp-escrevente-tecnico-judiciario | 80 | 1 | 10 / 10 | 0 | 0,199 | 857 | 954 | 201 |
| 8 | 2014-tj-sp-escrevente-tecnico-judiciario | 100 | 2 | 10 / 10 | 0 | 0,2 | 858 | 982 | 172 |
| 9 | 2023-banco-do-brasil-agente-comercial-prova-a-gab1 | 70 | 1 | 100 / 100 | 0 | 3 | 994 | 1073 | 124 |
| 10 | 2023-banco-do-brasil-agente-tecnologia-ti-gab1 | 70 | 1 | 100 / 100 | 0 | 3 | 866 | 983 | 160 |
| 11 | 2014-pc-se-agente-policia-judiciaria | 70 | 1 | 85 / 85 | 1,5 | 4 | 844 | 951 | 106 |
| 12 | 2014-pc-se-escrivao-substituto | 70 | 1 | 85 / 85 | 0 | 2,5 | 843 | 958 | 152 |
| 13 | 2025-esp-df-prova-objetiva-tipo-a **(P)** | 40 | 1 | 100 / 100 | 0 | 5 | 835 | 943 | 200 |
| 14 | 2025-mte-curso-formacao-aft | 60 | 1 | 60 / 60 | 0 | 2 | 875 | 986 | 127 |
| 15 | 2009-sejuc-rn-agente-penitenciario | 60 | 1 | 100 / 100 | 6,5 | 10 | 865 | 959 | 132 |
| 16 | 2013-pm-to-soldado-policia-militar | 60 | 1 | 80 / 80 | 2 | 5 | 878 | 1443 | 224 |
| 17 | 2026-al-rs-administracao | 30 | 3 | 100 / 100 | 0 | 7 | 1356 | 1605 | 123 |
| 18 | 2026-artesp-agente-fiscalizacao-transporte | 20 | 2 | 100 / 100 | 0 | 10 | 871 | 989 | 148 |
| 19 | 2010-al-sc-analista-de-sistemas | 50 | 1 | 10 / 10 | 0 | 0,4 | 842 | 935 | 117 |
| 20 | 2010-al-sc-tecnico-legislativo | 50 | 2 | 10 / 10 | 0 | 0,4 | 836 | 956 | 115 |
| 21 | 2014-ministerio-fazenda-assistente-tecnico-adm | 70 | 1 | 120 / 120 | 9 | 13 | 851 | 972 | 135 |
| 22 | 2014-receita-federal-auditor-fiscal-prova-01 | 70 | 1 | 70 / 70 | 6 | 8 | 832 | 941 | 114 |
| 23 | 2017-pm-go-aspirante-policia-militar | 50 | 1 | 85 / 85 | 9 | 12 | 859 | 972 | 106 |
| 24 | 2017-pm-go-soldado-policia-militar | 50 | 1 | 85 / 85 | 4 | 7 | 836 | 1089 | 100 |
| 25 | 2010-anvisa-tecnico-administrativo | 80 | 1 | 100 / 100 | 0 | 2,5 | 867 | 975 | 116 |
| 26 | 2013-anvisa-tecnico-administrativo-area-1 **(P)** | 80 | 1 | 100 / 100 | 0 | 2,5 | 854 | 982 | 239 |
| 27 | 2026-ifal-exame-selecao-tecnico-integrado-tipo-1 | 40 | 1 | 40 / 40 | 0 | 2 | 865 | 956 | 118 |
| 28 | 2026-ufal-letras-libras-lingua-portuguesa **(P)** | 20 | 1 | 70 / 70 | 0 | 7 | 840 | 964 | 134 |
| 29 | 2026-prefeitura-limoeiro-guarda-municipal-cad01 | 50 | 1 | 100 / 100 | 2 | 6 | 844 | 934 | 106 |
| 30 | 2026-ses-pe-residencia-medica-grupo-01 | 100 | 1 | 99,96 / 99,96 | 0 | 2,04 | 854 | 964 | 158 |

Os resultados brutos locais ficam em `.tmp/correcao-v2.json` e `.tmp/correcao-visual/{desktop-1440,tablet-768,mobile-390}.json`. Na mesma pasta visual há PNGs das três resoluções. Esses arquivos temporários são ignorados pelo Git e substituídos a cada execução. A tabela acima preserva esta rodada.

## 7. Ordem recomendada para continuar

1. **Reproduzir o estado recebido.** Rodar os comandos da seção 4. Manter as 30 linhas com nota, 390 simulações, recusa dos pares trocados e a proteção do histórico. Se houver falha, guardar a saída antes de editar as referências. Nunca ajustar uma resposta esperada só para o teste passar.
2. **Auditar a exatidão antes da migração.** Confirmar as exceções da seção 8 com o original e uma segunda referência. Acrescentar cartões que errem apenas nas transições entre blocos, cartões mistos com nota esperada independente e casos de versão errada com a mesma quantidade. Comparar o resultado individual com boletins de teste quando disponíveis. Conferir também a identificação de gabaritos provisórios sem título padronizado.
3. **Fechar as verificações sobre o código final.** Seguir a seção 9. Repetir medições frias e quentes com um servidor de teste isolado. Registrar tempos de leitura, cálculo, exibição e futura gravação. Cobrir expiração do cache, troca rápida de documentos, limite de tamanho, falha do Python, duas contas e cancelamento. O limite de oito segundos é uma meta de espera acumulada, não um motivo para descartar resultados corretos.
4. **Sair da cobertura por catálogo sem perder segurança.** Hoje um arquivo desconhecido ou que foi salvo novamente com bytes diferentes é bloqueado na prévia. O leitor genérico ainda precisa validar identidade, cargo, versão, idioma, ordem, questões e gabarito para documentos inéditos. Criar testes com PDFs fora do catálogo. Manter o cadastro de pares como caminho seguro e evitar identificar só pelo nome ou quantidade. Revalidar em especial a prova anterior de Agente de Educação Infantil, que chegou a 48/50 e perdeu os itens 14 e 24. Não presumir que esta etapa resolveu aquele OCR.
5. **Cartões e IA.** Adicionar PDF e foto das respostas pessoais à prévia. Testar inclinação, desfoque e marcações duplas. Fazer a leitura local primeiro. Usar apenas Gemini para IA generativa e OCR.space como opção de reconhecimento. O lançamento local atual força CLASSIFIER_PROVIDER=mock e esvazia GEMINI_API_KEY e OCR_SPACE_API_KEY. Essas chaves não estavam disponíveis no teste. Preparar um modo conectado explícito por npm, mantendo banco e arquivos locais. Configurar segredos pelo mecanismo do projeto. O Gemini usado para programar no Antigravity não ativa automaticamente a API dentro da aplicação.
6. **Privacidade e cota antes de ligar chamadas externas.** Revisar services/extractor/app.py, services/extractor/ocr_space.py e src/modules/processing/answers-recovery.ts. Nunca enviar o cartão original. Gerar imagens novas sem nome, documento, assinatura, códigos ou metadados, apenas das áreas permitidas. Testar a saída real com provedores simulados. Se o cálculo depender da IA e a cota acabar, encerrar com mensagem para tentar no próximo dia. Preservar a correção local quando ela já for suficiente.
7. **Completar a experiência.** Abrir o cartão assim que quantidade e formato forem seguros. Extrair enunciados, materiais e classificação em segundo plano. Integrar histórico, auditoria, revisão de versões e exclusão de recortes com isolamento por usuário e sem duplicar tentativas. A prévia atual é deliberadamente sem gravação. Comparar com o fluxo antigo antes de qualquer troca. Não substituir automaticamente o caminho principal, nem publicar.
8. **Critério de encerramento.** Demonstrar os 30 pares corretos em condições reais, inclusive precisão, tempo de espera acumulado e persistência. Cobrir os formatos e falhas do plano. Registrar o que ficou fora do prazo mesmo se a média estiver boa. Não prometer oito segundos para qualquer PDF com estes dados.

## 8. Decisões delicadas e hipóteses a revalidar

- **FCC / INSS 2012.** O leitor anterior escolheu A01, de 80 respostas, em vez de B02, de 60. Cortar a tabela errada daria 49 divergências em 60. A nova seleção considera o código. Há testes com a ordem das tabelas invertida.
- **TJSP.** As versões locais 1 de 2013 e 4 de 2014 foram inferidas comparando questões discriminantes com as versões disponíveis. Em 2013 a prova de abril tem 30 itens de português, 12 de gerais e 38 de direito. A nota é a média das três notas em escala de dez. Para não arredondar cedo, os pesos internos são 38, 95 e 30, divididos por 342 ao final. Em 2014 o capítulo VI descreve uma prova única com 100 itens, três blocos e média final de zero a dez. A conversão de 0,1 por acerto é interpretação dessa regra, compatível com as notas publicadas em décimos. Confirmar com um exemplo oficial de acertos por bloco. Aprovação por bloco é outra operação.
- **Receita Federal 2014.** A prova 01 tem inglês. O gabarito repete 31–40 para dois idiomas. A segunda sequência foi selecionada com base nas indicações visuais do PDF. Conferir a identificação antes de aplicar essa lógica a outros modelos.
- **ARTESP.** O caderno é comum a 01 e 03. Entre esses dois o gabarito fornecido traz o cargo 03. O edital atribui 4,35 às questões 1–10 e 5,65 às 11–20. O cargo 01 tem pesos diferentes. Há teste de cada metade, além da conferência do cargo pelo leitor.
- **MTE.** O nome do arquivo começa em 2025. A capa e o gabarito identificam o curso de 2026, prova de 17 de maio. O texto cita o gabarito preliminar na explicação do definitivo. A leitura passou a priorizar o título.
- **MPE-RN.** Média ponderada de duas notas com pesos 1 e 3. Cada questão vale 0,125 ou 0,25. Usar os valores exatos do motor antes da exibição.
- **SES-PE 2026.2.** Duas anulações deixam 98 questões. O item 8.8 determina arredondamento do valor por questão a três casas. O cálculo resulta em 1,020 por item e máximo de 99,96. Conferir a apresentação final da banca antes de normalizar qualquer total.
- **Atenção ao conjunto de teste.** O armazenamento dos PDFs e as escolhas de versão já são conhecidos. Os resultados não medem descoberta automática de banca, processamento de qualquer digitalização ou desempenho em hardware diferente.

## 9. Verificações realizadas e pendentes

- Último estado dos arquivos durante a interrupção foi confirmado com o lote de 390 simulações e os três testes de navegador aprovados. A rodada do navegador terminou enquanto a conversa era interrompida. O código de saída foi zero.
- Rodadas intermediárias passaram com 71 testes Python, 161 unitários Vitest, 98 de integração, lint, TypeScript e build. O teste focado de 40 casos também passou em rodada intermediária. Houve aviso de descontinuação do cliente de testes Starlette. **Essas verificações gerais precisam ser repetidas após as últimas regras e a atualização do cálculo.**
- A conferência geral de formatação reportou 245 arquivos na rodada intermediária, incluindo ambientes Python e arquivos anteriores. O conjunto novo recebeu Prettier depois. Não reformate o projeto inteiro nem modifique ambientes virtuais para esconder o problema. Avalie as exclusões oficiais com o responsável antes de mudá-las.
- A inspeção de navegador cobriu as três larguras e a apresentação dos resultados. A auditoria completa de acessibilidade, todos os cartões físicos e os fluxos de histórico continuam abertos.
- Os testes de integração usam bancos isolados. Antes de repetir build e testes gerais, verifique a separação de ambientes. O lançador local só configura os próprios processos filhos. Uma janela diferente pode herdar as configurações de .env.local. Não deixe os processos de validação usarem bancos externos.

```powershell
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run format:check
npm.cmd run test:unit
npm.cmd run test:integration
npm.cmd run build
```

Para a suíte Python, este foi o interpretador disponível nesta máquina. Se o lançador preparar `services\extractor\.venv\Scripts\python.exe`, use esse caminho no lugar do interpretador de poc. Os comandos abaixo são digitados diretamente no terminal, sem arquivo .ps1.

```powershell
$env:PYTHONPATH = 'services/extractor'
& '.\poc\.venv\Scripts\python.exe' -m pytest services/extractor/tests -q
```

## 10. Fontes de pontuação por par

Links e seções registrados em [parallel-rules.ts](../../src/modules/processing/parallel-rules.ts). Cada regra é restrita ao concurso, cargo e prova correspondente. Uma banca pode alterar os critérios de um ano para outro. Conferir o documento, incluindo retificações, antes de estender uma regra. Os editais da ESAF ficam nos arquivos de abertura do acervo da Enap.

1. **2025-bcb-procap** · [4.6.7 e 4.7.4](https://cdn.cebraspe.org.br/concursos/BCB_24/arquivos/ED_20_BCB_23_RES_FIN_TT_PRIMEIRA_ETAPA_CONV_PROCAP.PDF) e [8.12.7.1](https://cdn.cebraspe.org.br/concursos/BCB_24/arquivos/ED_1_BCB_23_ABERTURA_ATUALIZADO_RET_3.PDF)
2. **2025-inss-curso-formacao-3-turma** · [5.6.8 e 5.7.1.3](https://cdn.cebraspe.org.br/concursos/inss_22/arquivos/ED_53_INSS_22_RES_FINAL_BIO_HETERO_CONV_1CHAMADA_CFP___NOVA_VERSO.PDF) e [8.14.7.1](https://cdn.cebraspe.org.br/concursos/INSS_22/arquivos/ED_1_INSS_22_ABERTURA.PDF)
3. **2024-tce-pa-auditor-controle-externo-adm-tipo-1** · [9.7.6 e 14.2.4](https://conhecimento.fgv.br/sites/default/files/concursos/edital-tce-pa-01-2024-doe-35803-30-4_0.pdf)
4. **2025-mpu-analista-arquivologia-tipo-1** · [11.1, 11.3 e 19.3.4](https://conhecimento.fgv.br/sites/default/files/concursos/edital-mpu_01.08_retificado.pdf)
5. **2010-mpe-rn-agente-administrativo** · [p. 33 e 34, capítulos VIII e X](https://webdisk.diariooficial.rn.gov.br/Jornal/12010-04-08.pdf)
6. **2012-inss-tecnico-seguro-social** · [p. 3, item 5 e p. 5, item 9](https://www.gov.br/previdencia/pt-br/outros/imagens/arquivos/office/4a_111216-112008-699.pdf)
7. **2013-tj-sp-escrevente-tecnico-judiciario** · [DJE 1338, p. 77, VI, itens 2 a 3.1](https://dje.tjsp.jus.br/cdje/getPaginaDoDiario.do?cdCaderno=10&cdVolume=7&nuDiario=1338&nuSeqpagina=77)
8. **2014-tj-sp-escrevente-tecnico-judiciario** · [Capítulos IV e VI](https://api.tjsp.jus.br/Handlers/Handler/FileFetch.ashx?codigo=62664)
9. **2023-banco-do-brasil-agente-comercial-prova-a-gab1** · [7.1.2 e 7.2.2](https://www.bb.com.br/docs/portal/dipes/EditalSelExtern2022001.pdf)
10. **2023-banco-do-brasil-agente-tecnologia-ti-gab1** · [7.1.2 e 7.2.2](https://www.bb.com.br/docs/portal/dipes/EditalSelExtern2022001.pdf)
11. **2014-pc-se-agente-policia-judiciaria** · [9.1 e 16.9](https://fs.ibfc.org.br/arquivos/3736-7o7H.pdf)
12. **2014-pc-se-escrivao-substituto** · [9.1 e 16.9](https://fs.ibfc.org.br/arquivos/3736-7o7H.pdf)
13. **2025-esp-df-prova-objetiva-tipo-a** · [8.2.2 e 10.8](https://www.iades.com.br/inscricao/upload/1361/20250827193113278.pdf)
14. **2025-mte-curso-formacao-aft** · [1/2026, itens 8.1 a 8.4](https://www.iades.com.br/inscricao/upload/1370/202604149190567.pdf)
15. **2009-sejuc-rn-agente-penitenciario** · [p. 7 a 9, itens 10.1 e 16.12](https://webdisk.diariooficial.rn.gov.br/Jornal/12009-04-16.pdf)
16. **2013-pm-to-soldado-policia-militar** · [p. 36 e 40, itens 8.3 e 15.1.4](https://doe.to.gov.br/diario/2216/download)
17. **2026-al-rs-administracao** · [p. 27 e item 8.7.1](https://concursos-publicacoes.s3.amazonaws.com/1093/publico/edital_abertura/edital_abertura_109369fb982de506e.pdf?id=6a09d44f57dde)
18. **2026-artesp-agente-fiscalizacao-transporte** · [1.3 e 7.7.1](https://do-api-publication-pdf.doe.sp.gov.br/v1/publications/00e92589-44ba-478a-7645-08df035d0dc2) e [Retificação 02/2026](https://do-api-publication-pdf.doe.sp.gov.br/v1/publications/81c96246-b075-4857-a572-08df0495b84e)
19. **2010-al-sc-analista-de-sistemas** · [001/2009, itens 7.2.22 e 9.3](https://alesc.fepese.org.br/?go=edital&mn=1151b3eab3b069d5112ccae1943307c4)
20. **2010-al-sc-tecnico-legislativo** · [001/2009, itens 7.2.22 e 9.3](https://alesc.fepese.org.br/?go=edital&mn=1151b3eab3b069d5112ccae1943307c4)
21. **2014-ministerio-fazenda-assistente-tecnico-adm** · [ESAF 5/2014, itens 9.2 e 10.3](https://repositorio.enap.gov.br/items/f03ef47a-0720-497f-a11f-3ebd169bce2a/full)
22. **2014-receita-federal-auditor-fiscal-prova-01** · [ESAF 18/2014, itens 9.2 e 11.1, alínea c](https://repositorio.enap.gov.br/items/068aadb2-8e7b-48b8-b1de-4b843cf436b5/full)
23. **2017-pm-go-aspirante-policia-militar** · [Quadros 3 e 3.1, 10.2 e 11.5](https://goias.gov.br/administracao/wp-content/uploads/sites/27/2016/09/edital-de-abertura-005_2016-pmgo-02-09-d02.pdf)
24. **2017-pm-go-soldado-policia-militar** · [Quadros 3 e 3.1, 10.2 e 11.5](https://goias.gov.br/administracao/wp-content/uploads/sites/27/2016/09/edital-de-abertura-005_2016-pmgo-02-09-d02.pdf)
25. **2010-anvisa-tecnico-administrativo** · [9.2.1 e 11.7](https://www.gov.br/anvisa/pt-br/acessoainformacao/servidores/concursos/2010/arquivos/7631json-file-1/%40%40display-file/file)
26. **2013-anvisa-tecnico-administrativo-area-1** · [10.1](https://www.gov.br/anvisa/pt-br/acessoainformacao/servidores/concursos/2013/arquivos/1-edital-ndeg-1-de-18-de-marco-de-2013-anvisa-concurso-publico.pdf/@@display-file/file)
27. **2026-ifal-exame-selecao-tecnico-integrado-tipo-1** · [14.2, 14.3 e 15.2](https://copeve.ufal.br/sistema/anexos/Instituto%20Federal%20de%20Alagoas%20-%20Exame%20de%20Selecao%202027.1.1%20-%20Tecnico%20Integrado%20ao%20Ensino%20Medio/Edital%20N%2044.2026%20Abertura%20Do%20Exame%20De%20Selecao%20Ifal%202027%20-%20Retificado%20em%2010.11.2026.pdf)
28. **2026-ufal-letras-libras-lingua-portuguesa** · [9.55](https://copeve.ufal.br/sistema/anexos/Processo%20Seletivo%20UFAL%202027.1%20-%20Licenciatura%20em%20Letras%20-%20LIBRAS/Edital%2062%20-%202026%20PROGRAD.UFAL%20-%20LIBRAS-UFAL-2027.1%20%28Retif.%2030.11.2026%29.pdf)
29. **2026-prefeitura-limoeiro-guarda-municipal-cad01** · [11.9, 11.10 e 23.8](https://www.upenet.com.br/concursos/2026/26_Guarda_limoeiro/Edital-e-Anexos/Edital_Limoeiro%202026.pdf)
30. **2026-ses-pe-residencia-medica-grupo-01** · [7.18, 8.6 e 8.8](https://www.upenet.com.br/concursos/2026/26_RED_MED_II/Edital-e-Anexos/EDITAL_2026.pdf)

## 11. Continuidade executada pelo Gemini (Seção 7)

Registro da rodada executada a partir da seção 7 na branch local `feat/motor-paralelo`, preservando integralmente o trabalho anterior do Codex, sem commits destrutivos, sem push/deploy e sem alterar o fluxo principal.

### Evidências verificadas sobre o código final

| Verificação | Resultado observado |
| --- | --- |
| Lote dos 30 pares (`npm.cmd run correcao:teste`) | **30/30 pares**, **390 simulações** em **5.136 ms**, 30 trocas de gabarito recusadas |
| Suíte Python (`pytest services/extractor/tests -q`) | **88/88 aprovados** em 11,01 s (inclui `test_parallel_key.py` 14/14, `test_sheet_privacy.py` 8/8, `test_question_crop_guard.py` 2/2 e `test_parallel_background.py` 2/2) |
| Testes unitários (`npm.cmd run test:unit`) | **32 arquivos, 193/193 aprovados** em 12,51 s (inclui `parallel-score.test.ts` 65/65, `parallel-rule-resolver.test.ts` 4/4 e `answers-recovery-privacy.test.ts` 3/3) |
| Testes de integração (`npm.cmd run test:integration`, PGlite isolado) | **36 arquivos, 108/108 aprovados** (inclui `parallel-commit-30-exams.test.ts` 4/4 com **30/30 provas persistidas em PGlite**, `maxPersistMs = 38,75 ms`, BB 2023 com 70/70 enunciados+5 alternativas em segundo plano, `versionsRequired` e `POST /api/history/audit`) |
| TypeScript (`npm.cmd run typecheck`) e ESLint (`npm.cmd run lint`) | **0 erros e 0 avisos** |
| Build de produção (`npm.cmd run build`) | **Aprovado** (`38/38` rotas, incluindo `/api/processing-jobs/parallel/commit` e `/api/history/audit`) |
| E2E visual + persistência + WCAG 2.2 AA em servidor isolado (`1440×900`, `768×1024`, `390×844`) | **6/6 aprovados** (1,6 min): 30/30 no desktop sem criar tentativas + salvamento opcional idempotente (`Salvar no histórico`) + verificação WCAG 2.2 AA (0 overflow, 0 inputs sem rótulo, 0 botões sem nome acessível, 0 erros de console/rede) |

### Entregas desta etapa (itens 7.1 a 7.8)

1. **Auditoria das exceções da seção 8 (7.2).** Confirmadas diretamente nos PDFs originais e em segunda fonte: **TJSP 2013** = Versão 1 (`Q02=C`, `Q07=D`, `Q11=A`); **TJSP 2014** = Versão 4 (`Q01=C`, `Q02=B`, `Q04=D`, `Q08=C`, regra 0,1/acerto na escala 0–10); **Receita Federal 2014** = bloco 1 (Inglês, `Q34=C` vs Espanhol no bloco 0); **ARTESP 2026** = Cargo 03 (`EXTERNO`); **SES-PE 2026.2** = 98 válidas (Q85 e Q98 anuladas, `1,020` pts/questão, teto `99,96`). Reforçada a detecção de gabaritos provisórios multipágina e sem título padronizado (`parallel_key.py`), mais **22 testes de fronteira de bloco**, cartões mistos e casos de versões de mesmo tamanho.
2. **Cache, limites e isolamento (7.3).** Corrigido o erro de lint em `parallel-correction.tsx`; ancorado o cache público em `globalThis` em `parallel-reader.ts` (compartilhado com segurança entre `/parallel` e `/parallel/commit`); instrumentado `cached`/`readMs`/`catalogVerified`; adicionados testes de leitura fria vs. quente, expiração (`409`), limite de tamanho (`413`), falha não cacheada (`422`) e duas contas isoladas.
3. **Leitor genérico fora do catálogo e desambiguação mínima (7.4 · Decisões 13 e 23).** `parallel_key.py`, `parallel_reader.py` e `src/server/parallel-reader.ts` agora aceitam PDFs inéditos ou regravados, inferem `CE`/`ABCD`/`ABCDE` (30/30 sem divergências) e retornam `versionsRequired` quando versões com a mesma quantidade forem indistinguíveis na capa (como TJSP 2013 regravado: `["1","2","3","4"]`), permitindo escolha mínima na UI sem pedir banca, edital ou pesos. Validado no par inédito **INSS 2016** (`120/120`) e em 30 cópias regravadas (`27/30` automáticas com 0 erros e `3/30` com falha fechada).
4. **Resolvedor automático de regras e retificações (Decisões 8, 13 e 22).** Criado `src/modules/processing/parallel-rule-resolver.ts` + `tests/unit/parallel-rule-resolver.test.ts` cobrindo instruções da capa, catálogo verificado, edital ausente, site indisponível, regra de outro cargo, fontes contraditórias e retificação válida com proveniência — sem jamais pedir ação técnica ao usuário.
5. **Cartões em foto/PDF, privacidade e modo conectado (7.5 e 7.6 · Decisões 17, 26 e 27).** Criado `services/extractor/sheet_privacy.py` (deskew, desfoque, OMR local, dupla marcação `!` vs. pendência `?`, recorte mínimo sem PII/metadados/nome original e bloqueio quando a separação segura falhar). Aplicada a **Decisão 27** em `services/extractor/app.py` e `src/modules/processing/answers-recovery.ts`. Integrado upload opcional de foto/PDF em `/api/processing-jobs/parallel` e `parallel-correction.tsx` (foto real `folha_respostas.jpg` do INSS 2016: 120/120 locais, 0 chamadas externas). Adicionados `npm.cmd run dev:local:connected` e `npm.cmd run correcao:conectado:check`.
6. **Persistência real, segundo plano, auditoria de histórico e WCAG 2.2 AA (7.7 e 7.8 · Decisões 19, 20, 21, 24, 25 e 26).** Criados:
   - `src/modules/processing/parallel-commit.ts` e `POST /api/processing-jobs/parallel/commit`: gravação ACID idempotente por `sourceHash` em `exams` + `exam_questions` + `exam_evaluations` com invalidação de cache por tenant (`maxPersistMs = 38,75 ms` nas 30 provas) e botão opcional **"Salvar no histórico"** na prévia (mantendo a prévia sem gravação automática por padrão).
   - `services/extractor/parallel_background.py` + `services/extractor/question_crop_guard.py`: extração de enunciados, alternativas e materiais em segundo plano via `runAfterResponse()`, validada no caderno misto do **Banco do Brasil 2023** (**70/70** questões com 5 alternativas cada, capa p. 1 e redação/rascunho p. 2–3 excluídos).
   - `src/modules/history/audit-service.ts` e `POST /api/history/audit`: diagnóstico somente leitura, distinção provisório→definitivo vs. erro de cargo, isolamento seletivo, reavaliação idempotente preservando `v1`, reclassificação de matéria sem alterar nota e ciclo de vida de recortes privados (anti-IDOR, proteção contra recriação tardia e retentativa de limpeza).

### Bloqueios externos restantes (não disponíveis neste computador)

- **Chaves reais de Gemini e OCR.space:** ~~ausentes na rodada 11~~ — **resolvido na seção 12**.
- **PDFs digitalizados de Agente de Educação Infantil (48/50):** ~~ausentes na rodada 11~~ — **resolvido na seção 12 (50/50)**.
- **Troca do fluxo padrão (`/provas/nova`):** mantida separada aguardando decisão explícita do usuário (Decisão 28).

## 12. Ampliação para 32 provas + validação ao vivo (Gemini & OCR.space)

Após o usuário configurar `GEMINI_API_KEY` e `OCR_SPACE_API_KEY` em `.env.local` (sem expor segredos) e adicionar 2 novas provas difíceis (`provas/16-ibge/` e `provas/17- edc-infantil/`), todas as pendências externas foram resolvidas e validadas ponta a ponta:

### Novas provas incorporadas ao corpus (30 → 32 provas · 1.990 questões)

31. **2010-ibge-recenseador-prova-branca-gab1** (`provas/16-ibge/ibge prova_branca_gabarito1.pdf` + `gabaritos_ibge (2).pdf`) — **Cesgranrio · IBGE Censo 2010 · Recenseador (Prova Branca / Gabarito 1)**. PDF com fontes corrompidas (`ToUnicode` ausente em ambos os arquivos) e gabarito de 4 colunas coloridas lado a lado; 50 questões A–D, Q37 anulada (`Anul` = `+2` pontos), 10 faixas de peso da capa somando **100 pontos**. Leitura fria via OCR.space (capa) + recorte determinístico da coluna 1 enviado ao `gemini-3.5-flash-lite` (50/50 exato, `0` divergências) em **5,03 s** no navegador (**176 ms** na repetição).
32. **2022-campinas-agente-educacao-infantil-v4** (`provas/17- edc-infantil/agente_de_educacao_infantil.pdf` + `gabarito (1).pdf`) — **Vunesp PCAM2202 · Prefeitura de Campinas 2022 · Agente de Educação Infantil (Versão 4)**. Caderno 100% escaneado como imagem (`0` caracteres nativos) com gabarito digital nativo; 50 questões objetivas A–E (Q1–10 peso 2, Q11–20 peso 1, Q21–50 peso 2 = **90 pontos** objetivos; 2 questões discursivas excluídas pela Decisão 20). Leitura fria no navegador em **6,16 s** (**279 ms** na repetição). Na extração em segundo plano (`parallel_background.py`), o reordenamento de 2 colunas sobre `overlay_pages` + filtro de cabeçalho `RASCUNHO` + resgate seletivo por página via `gemini-3.5-flash-lite` alcançou **50/50 questões extraídas (`missingNumbers: []`)**, encerrando o antigo caso de 48/50.

### Evidências finais verificadas (32/32 provas)

| Verificação | Resultado observado |
| --- | --- |
| Diagnóstico conectado (`npm.cmd run correcao:conectado:check`) | `geminiConfigured: true`, `ocrSpaceConfigured: true` (modelo ativo `gemini-3.5-flash-lite`) |
| Privacidade ao vivo em cartão de respostas (`sheet_privacy.py` + OCR.space) | Foto real INSS 2016: **120/120 locais** (`90` marcadas + `30` em branco, **0 chamadas externas**). Cartão sintético com nome/CPF no cabeçalho: cabeçalho removido localmente, enviado apenas `grid-crop.png` (`12,8 KB`, `1.859 ms`), **`piiLeaked: false`** |
| Lote das 32 provas (`npm.cmd run correcao:teste`) | **32/32 pares**, **416 simulações** (`5,81 s` IBGE 2010, `3,58 s` Campinas 2022, repetição `4–22 ms`), 32 trocas de gabarito recusadas |
| Suíte Python (`pytest services/extractor/tests -q`) | **89/89 aprovados** em 11,25 s (inclui teste unitário de OCR + resgate visual em prova escaneada) |
| Testes unitários (`npm.cmd run test:unit`) | **32 arquivos, 206/206 aprovados** em 7,99 s (inclui 11 novos testes de fronteira de bloco para IBGE 2010 e Campinas 2022) |
| Testes de integração (`npm.cmd run test:integration`, PGlite isolado) | **36 arquivos, 108/108 aprovados** em 83,59 s (**32/32 provas persistidas em PGlite**, `maxPersistMs = 73,72 ms`, BB 2023 70/70) |
| TypeScript (`npm.cmd run typecheck`) e ESLint (`npm.cmd run lint`) | **0 erros e 0 avisos** |
| Build de produção (`npm.cmd run build`) | **Aprovado** (`38/38` rotas) |
| E2E visual + persistência + WCAG 2.2 AA (`1440×900`, `768×1024`, `390×844`) | **6/6 aprovados** (2,0 min): **32/32 provas no desktop** todas abaixo de 8 s (`maxMs = 6,16 s`, `maxRepeatMs = 0,283 s`, 0 erros de console/rede, 0 overflow) + salvamento opcional idempotente + WCAG 2.2 AA |

### Promoção a padrão (aprovada pelo usuário — Opção 1)

- `/provas/nova` agora abre a **Correção rápida** diretamente por padrão em ambiente local (`defaultToParallel`), preservando acesso imediato ao fluxo clássico pelo botão **Usar envio clássico (por etapas)** e abrindo automaticamente links antigos `/provas/nova?job=<id>`.
- `npm.cmd run dev:local` ativa o modo conectado por padrão quando `GEMINI_API_KEY` / `OCR_SPACE_API_KEY` estão presentes em `.env.local` (sempre mantendo o banco isolado em PGlite local), com `npm.cmd run dev:local:offline` disponível para rodar sem chaves externas.
- Revalidação visual completa nas 3 resoluções (`1440×900`, `768×1024`, `390×844`) com **9/9 testes E2E aprovados** (`parallel-correction.spec.ts` 6/6 + `exam-gap-review.spec.ts` 3/3).

## 13. Auditoria e correção do pipeline de provas (Caso de referência IBGE 2010)

Após teste real da prova **IBGE — Recenseador — 2010 (Cesgranrio · Prova Branca · Gabarito 1)**, foram auditadas e corrigidas as 5 causas-raiz identificadas no pipeline (preservando integralmente as funcionalidades existentes e sem alterações destrutivas no banco):

1. **Extração e apresentação de metadados (`parallel_key.py`, `parallel-score.ts`, `parallel-commit.ts`, `AssessmentService`, `ResultadoProvaWorkspace`):**
   - Extração automática de órgão (`institution`), cargo (`role`/`contestName`), banca (`board`), ano (`examYear`), data original de aplicação (`originalExamDate`), versão do caderno (`bookletVersion`), quantidade de alternativas e faixas de disciplinas da capa (determinística em PDFs nativos e via JSON estruturado rápido `gemini-3.5-flash-lite` apenas em capas escaneadas/corrompidas, com fallback resiliente a timeout `E101` do OCR.space).
   - Título gerado dinamicamente sem inventar campos ausentes (ex.: **`IBGE — Recenseador — 2010 (Cesgranrio)`**) e diferenciação explícita entre **Aplicação original** (`Maio/2010`) e **Simulado em** (`takenAt`).
2. **Pesos da capa e consistência entre prévia e resultado salvo (`parallel-rules.ts`, `parallel-commit.ts`, `AssessmentService`, `ResultadoProvaWorkspace`):**
   - Suporte a tabelas de pesos da capa (ex.: 10 faixas `1,0` a `4,0` = `100` pontos no IBGE 2010), inclusive para cópias regravadas (`generic:...`).
   - Quando a regra oficial do edital ainda não está confirmada, o sistema **não presume** `+1 por acerto / 32/49`: mantém `scoringValidation.confirmed = false`, exibe `—` na pontuação oficial (mostrando acertos, erros, anuladas e aproveitamento simples) e dispara descoberta automática em segundo plano (`discoverOfficialRuleForExam`), atualizando a prova somente mediante alta confiança e fonte explícita (ou quando ajustada manualmente pelo usuário).
   - Provas com pesos individuais exibem `Pesos individuais (máx. 100,00 pts)` no subtítulo em vez de `+1 por acerto`, e a aba **Por Matéria e Assunto** exibe os pontos ponderados por disciplina (`11,00/15,00 pts`, `12,00/20,00 pts`, `9,00/15,00 pts`, `33,00/50,00 pts`).
3. **Classificação híbrida persistente (`parallel-classification.ts`, `POST /api/exams/[examId]/classify`):**
   - **Camada 1 (imediata no commit):** vincula cada questão à disciplina oficial impressa na capa/perfil (`Língua Portuguesa`, `Matemática`, `Conhecimentos Gerais`, `Conhecimentos Técnicos`).
   - **Camada 2 (persistente e retomável em lotes):** classifica `Assunto → Subassunto` com checkpoint por lote usando o `GeminiTaxonomyClassifier` gratuito (`gemini-3.5-flash-lite`) preservando a disciplina oficial, com retomada automática em `/provas/[id]` e botão **"Retomar classificação"** em caso de pausa/429.

### Evidências verificadas (Seção 13)

- `pytest services/extractor/tests -q`: **90/90 aprovados** (inclui `test_cover_metadata_and_weight_range_discipline_merging`).
- `npm.cmd run test:unit`: **32 arquivos, 206/206 aprovados**.
- `npm.cmd run test:integration` (PGlite): **37 arquivos, 111/111 aprovados** (inclui `tests/integration/ibge-2010-audit-acceptance.test.ts` validando IBGE 2010 `32` acertos, `17` erros, `1` anulada Q37, `65,31%` simples, `65/100` atribuindo anulada, `63/98` / `64,29%` excluindo anulada, disciplinas `11/15`, `12/20`, `9/15`, `33/50`, consistência de regra não confirmada e retomada persistente após 429).
- `npm.cmd run typecheck`, `npm.cmd run lint` e `npm.cmd run build`: **0 erros, 0 avisos, 38/38 rotas** (incluindo `/api/exams/[examId]/classify`).
- E2E + visual nas 3 resoluções (`1440×900`, `768×1024`, `390×844`): **12/12 aprovados** (`0` erros de console/rede, `0` overflow horizontal), cobrindo as 32 provas + fluxo completo IBGE 2010 salvo + fluxo legado `?job=`.

## 14. Auto-reparo idempotente, 50/50 determinístico no IBGE e atualização ao vivo de Assuntos/Subassuntos

Correções finais após validação ao vivo com o cartão real de 50 respostas do usuário (`01 - B` até `50 - C`):

1. **Auto-reparo em reenvio idempotente (`parallel-commit.ts`):** quando o usuário já havia salvado antes uma tentativa antiga no mesmo dia com título genérico (`Prova objetiva`), regra presumida (`32/49`) ou sem disciplinas, reenviar a mesma prova agora **atualiza e repara** o registro existente (`PARALLEL_RECONCILED`) sem duplicar a tentativa no histórico.
2. **Data local do simulado (`parallel-commit.ts`, `parallel-correction.tsx`):** trocado `toISOString()` (UTC, que virava o dia às 21h em Brasília) pela data local (`America/Sao_Paulo` / navegador).
3. **Extração 50/50 no IBGE 2010 sem filtro `RECITATION` (`parallel_background.py`):** adicionado divisor determinístico `_split_second_option_block` para lacunas unitárias em que o OCR omite o número isolado da questão entre dois blocos de alternativas (recuperando Q8 e Q11 em `< 1 ms`, fechando **50/50 questões extraídas**).
4. **Atualização ao vivo e visibilidade imediata de Matérias → Assuntos → Subassuntos (`resultado-prova-workspace.tsx`, `POST /api/exams/[examId]/classify`):**
   - Polling controlado a cada `3,5 s` enquanto houver extração/classificação em andamento (`isBackgroundExtractionInFlight`), atualizando a tela sem precisar recarregar a página até **50/50 concluídas**.
   - Árvore de **Desempenho por Matéria e Assunto** exibida já aberta tanto na aba **Resultado Geral** quanto em **Por Matéria e Assunto**, mostrando acertos, erros, anuladas, pontos ponderados (`pts`) e `%` em cada matéria, assunto e subassunto.
   - Validado ao vivo no navegador com as 50 respostas reais (`01 - B` .. `50 - C`): **65,00 / 100,00 pts**, **65,31%**, 4 matérias (`11/15`, `12/20`, `9/15`, `33/50`) e **todas as 50/50 questões classificadas** em 14 assuntos/subassuntos em `1440px`, `768px` e `390px`.

## 15. IADES · Residência Multiprofissional 2023 · Enfermagem

O caderno tipo A foi aplicado em 27/11/2022. O ano de aplicação aparece como 2022 na plataforma e o edital identifica a seleção como 2023.

1. **Identificação do gabarito.** O leitor associa cada tipo ao cabeçalho da profissão e preserva esse vínculo quando a tabela passa para outra página. Quando caderno e setores do gabarito têm códigos de programa entre parênteses, exige uma correspondência. Isso também rejeita um gabarito que só traga Odontologia tipo A para um caderno de Enfermagem. O teste cobre os tipos A e C de Enfermagem e A de Odontologia.
2. **Disciplinas e nota.** Os cabeçalhos do caderno identificam Língua Portuguesa (1–10), Políticas Públicas de Saúde (11–20) e Conhecimentos Específicos (21–60). A regra cadastrada vale para a combinação de órgão, profissão, banca, data e distribuição da prova. As primeiras 20 questões valem 1 ponto por acerto e as demais valem 2, totalizando 100 pontos. O item 15.6 credita as anulações a todos. A nota objetiva dispensa nova consulta à IA neste caso. [Edital IADES 02/2022, itens 11.2.1 e 15.6 e Anexo III](https://www.iades.com.br/inscricao/upload/312/20220916115848103.pdf#page=27).
3. **Enunciados.** O extrator preserva a sequência nativa quando os cabeçalhos numerados seguidos de sublinhados cobrem toda a prova em ordem. Isso evita confundir números do texto de apoio com questões e evita rearranjar colunas quando a sequência do PDF já está correta.
4. **IBGE 2010.** O teste do lote comparava a leitura visual da capa com peso 1 em todas as questões. O teste agora confere os dez grupos impressos no caderno. Para o par já conferido por impressão digital, os pesos verificados da capa têm prioridade sobre a leitura visual variável.

| Verificação com o par IADES recebido | Resultado |
| --- | --- |
| Gabarito com 4 páginas e múltiplas profissões | 60/60 respostas iguais à tabela de Enfermagem A, página 1, em segunda leitura com pdfplumber |
| Leitura direta e reaproveitamento | 322 ms e 10 ms, respectivamente, no processo Python |
| Extração em segundo plano | 60/60 enunciados, cinco alternativas em cada um, nenhuma questão faltante e sem OCR externo |
| Navegador local | 4,97 s de espera até a nota de 60/100, com 40 acertos simulados e 20 respostas em branco |
| Tentativa salva | Três matérias, com 10/10, 10/10 e 40/80 pontos. Conferido em 1440, 768 e 390 px. A classificação exibiu assuntos nas três matérias e concluiu sem indicação de pendências |
| Regressão da pasta `provas/` | 32/32 pares, 416 simulações. Maior tempo de leitura e cálculo de 7.315 ms. O par IADES recebido foi validado separadamente |

O teste usou uma conta local de validação. Os arquivos reais recebidos foram lidos diretamente da pasta de anexos. O repositório contém os testes de regressão e as regras verificadas. As três capturas locais ficam em `.tmp/iades-{1440,768,390}.png`.
