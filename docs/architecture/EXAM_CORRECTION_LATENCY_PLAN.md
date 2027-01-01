# Plano para acelerar a correção de provas

## Objetivo

Entregar a nota final da prova inteira em até 8 segundos em pelo menos 19 de cada 20 correções nas condições de referência, para provas de até 120 questões. Usar IA somente diante de dúvida ou risco de erro ou quando faltar informação sobre a regra de pontuação, dentro da cota gratuita. Exibir o andamento e tratar as pendências de leitura sem comprometer a nota.

## Registro da auditoria para retomada

A [auditoria atual](../audit/CURRENT_SYSTEM_AUDIT.md) registra 19 achados ordenados por gravidade, candidatos à limpeza e resultados de validação. O [inventário técnico](../audit/CURRENT_SYSTEM_INVENTORY.md) mapeia as entradas do sistema. Os itens de segurança, GitOps, interface e limpeza ficam registrados para trabalho futuro. Nesta intervenção, o foco é a velocidade e a confiabilidade da correção de provas.

Três observações da auditoria orientam a investigação de tempo. Um gabarito digital curto acionou OCR externo antes da tentativa de interpretar o texto nativo. A rota do fluxo PDF aguarda extração e classificação dentro da mesma requisição. A suíte do coletor encontrou lacunas em provas de duas colunas e em arquivos com páginas digitais e escaneadas. Ainda é preciso medir quanto cada etapa custa com amostras representativas para escolher a abordagem.

## Decisões da entrevista

| Etapa | Decisão necessária | Estado |
| --- | --- | --- |
| 1 | Contar os 8 segundos a partir da chegada dos arquivos ao sistema, incluindo leitura e cálculo | Adotada a recomendação na resposta «Pode seguir com o plano» |
| 2 | Entregar a nota da prova inteira. Aceitar respostas em texto ou foto/PDF. No cartão de resposta preenchido na aplicação, abrir a marcação assim que a quantidade de questões e o tipo de resposta forem identificados, enquanto o restante da prova é processado em segundo plano | Definido e corrigido pelo usuário |
| 3 | Em caso de dificuldade de leitura ou ambiguidade, pedir ajuda à IA por meio de solicitações objetivas, simples e resolutivas | Definido pelo usuário |
| 4 | Se o processamento ultrapassar 8 segundos, avisar que levará mais tempo e explicar a etapa responsável. Se a cota de IA acabar, encerrar o processo e informar que a correção está temporariamente indisponível, com orientação para tentar no próximo dia | Definido pelo usuário |
| 5 | No cartão preenchido na aplicação, contar os 8 segundos a partir do envio das marcações pelo usuário | Definido pelo usuário |
| 6 | Permitir enviar o cartão enquanto a leitura continua, mostrar a etapa em andamento e apresentar a nota assim que estiver pronta. Após 8 segundos, explicar a demora | Definido pelo usuário |
| 7 | Testar PDFs digitais, fotos e provas escaneadas desde o início, com tempos registrados por formato | Definido pelo usuário |
| 8 | Oferecer seleção direta de prova no banco e identificação a partir dos arquivos enviados, reaproveitando dados existentes | Definido pelo usuário |
| 9 | Reaproveitar a prova encontrada apenas quando houver identificação segura. Em caso de dúvida, seguir o processamento normal dos arquivos enviados | Definido pelo usuário |
| 10 | Quando o usuário enviar um gabarito diferente do salvo, usar o gabarito enviado para aquela correção | Definido pelo usuário |
| 11 | Manter no banco a identificação das regras por banca e consultar a IA quando a informação ainda não estiver salva | Definido pelo usuário |
| 12 | Quando a prova apresentar claramente uma regra diferente da regra salva para a banca, usar a regra escrita na prova | Definido pelo usuário |
| 13 | Reaproveitar prova e gabarito disponíveis no banco quando houver identificação segura e solicitar os itens ausentes, incluindo as respostas do usuário | Definido pelo usuário |
| 14 | Quando a IA não conseguir resolver uma leitura duvidosa, apresentar o trecho ao usuário para conferência e correção | Definido pelo usuário |
| 15 | Usar provas de até 120 questões como referência inicial para a meta de 8 segundos e medir provas maiores separadamente | Definido pelo usuário |
| 16 | Combinar processamento no aparelho e serviços da aplicação, com avaliação de custo e velocidade | Definido pelo usuário |
| 17 | Aproveitar o aparelho de cada usuário por meio do navegador, com apoio dos serviços da aplicação. Medir também em celulares e aparelhos menos potentes | Definido pelo usuário |
| 18 | Se o aparelho do usuário tiver dificuldade para processar a prova, transferir o trabalho aos serviços da aplicação e manter o acompanhamento na mesma tela | Definido pelo usuário |
| 19 | Priorizar provas Cebraspe, FGV, FCC e Vunesp na validação inicial, incluindo certo/errado e múltipla escolha | Corrigido pelo usuário |
| 20 | Pelo menos 19 de cada 20 correções testadas devem concluir em até 8 segundos nas condições de referência | Definido pelo usuário |
| 21 | Manter respostas de leitura duvidosa pendentes, calcular o restante e fechar a nota apenas após a conferência | Definido pelo usuário |
| 22 | Medir separadamente o tempo até pedir conferência e o tempo para fechar a nota após a resposta do usuário | Definido pelo usuário |
| 23 | Acionar a IA quando houver sinais de dúvida ou risco de erro, inclusive quando a leitura automática tiver terminado | Definido pelo usuário |
| 24 | Agrupar questões duvidosas em pedidos pequenos à IA, dividindo quando necessário | Definido pelo usuário |
| 25 | Enviar à IA o trecho duvidoso com o contexto mínimo necessário para entendê-lo | Definido pelo usuário |
| 26 | Reutilizar respostas anteriores da IA entre provas quando trecho e contexto corresponderem com segurança. Respeitar o gabarito específico de cada prova | Definido pelo usuário |
| 27 | Guardar a análise com nível de confiança e reutilizar automaticamente apenas análises verificadas | Definido pelo usuário |
| 28 | Conferir automaticamente a análise da IA e pedir ajuda ao usuário quando a dúvida persistir | Definido pelo usuário |
| 29 | Distribuir a cota de IA conforme a necessidade e reservar parte para correções em andamento | Definido pelo usuário |

## Fluxo de correção

1. **Receber os dados.** O usuário escolhe uma prova do catálogo disponível à sua conta ou envia o arquivo. A identificação automática reaproveita dados da mesma prova e do mesmo caderno apenas quando a correspondência estiver comprovada. O hash do arquivo já é uma das evidências usadas pelo sistema. Banca, ano e título podem localizar candidatos. Uma correspondência incerta segue para leitura normal. O sistema pede apenas os materiais ainda necessários. [Reaproveitamento existente](../../src/modules/processing/qb-persistence.ts).
2. **Ler em paralelo.** Processar caderno, gabarito e respostas em paralelo quando uma leitura puder ocorrer sem os dados da outra. Ler primeiro o texto disponível nos PDFs digitais, inclusive em gabaritos curtos. Usar reconhecimento de texto ou de marcações em fotos e digitalizações conforme o tipo de entrada. Aproveitar o navegador para as tarefas que ele consegue executar dentro do tempo disponível. Quando o aparelho não avançar, o extrator da aplicação assume a etapa e o usuário acompanha pela mesma tela. Identificar quantidade e tipo de questão cedo para liberar o cartão na tela. [Fluxo atual da interface](../../src/components/provas/auto-processing-flow.tsx), [extrator](../../services/extractor/app.py).
3. **Resolver gabarito e pontuação.** Usar o gabarito enviado naquela correção e validar seu vínculo com o caderno. Quando o usuário não enviar um gabarito, usar o salvo se a correspondência for segura. Aplicar a regra claramente indicada na prova ou em suas instruções. Na ausência dela, consultar a regra disponível para a banca, desde que aplicável à prova. Se a regra relevante ainda não estiver salva, consultar a IA com os trechos pertinentes. Registrar fonte, escopo e versão da regra aplicada. Sugestões sem evidência suficiente seguem para conferência.
4. **Tratar dúvidas.** Usar verificações como alternativas fora da faixa, números repetidos ou ausentes, divergência entre leituras, versão de caderno incerta e marcas de baixa confiança. Consultar análises verificadas do mesmo trecho e contexto antes de gastar cota. Quando necessário, enviar dúvidas em grupos pequenos e com o contexto mínimo. Verificar a resposta contra o material. A confiança declarada pela IA serve como indicação e a verificação exige evidência independente ou conferência humana. Trechos ainda ambíguos aparecem para o usuário. Respostas duvidosas ficam pendentes, distintas de respostas em branco.
5. **Calcular e entregar a nota.** Reutilizar o motor de avaliação no servidor para a nota da prova inteira. Quando houver pendência, o cálculo das questões verificadas pode aparecer identificado como parcial. A nota final é gravada e exibida após resolver o que afeta o resultado. Classificação por assunto e preparação das análises detalhadas continuam em segundo plano. [Motor atual](../../src/modules/assessment/engine.ts).

### Progresso, reserva de cota e recuperação

- Exibir a etapa real, incluindo leitura do gabarito, transferência para o servidor, conferência com IA ou cálculo. Ao ultrapassar 8 segundos de processamento, informar que a correção levará mais tempo e identificar a etapa atual. O cartão enviado enquanto a leitura está em andamento fica registrado e a nota aparece quando estiver pronta.
- Reutilizar a configuração e a telemetria de uso existentes. Reservar cota de forma atômica para pequenos pedidos, contabilizar requisições e tokens efetivos e liberar reserva ociosa ou vencida. Proteger a parcela das correções em curso e impedir que uma única prova reserve toda a cota. Ajustar os limites a partir das medições. Distinguir indisponibilidade temporária de esgotamento diário. Se uma correção precisar de IA e a cota estiver esgotada, encerrar a tentativa e orientar que o usuário tente no próximo dia. Correções que já têm dados suficientes seguem até a nota. [Serviço de uso](../../src/modules/usage/service.ts).
- Manter o mesmo identificador de correção durante a transferência navegador–servidor. Gravar progresso e respostas por etapa, com operações repetíveis e proteção contra resultados atrasados de uma tentativa anterior. Recuperar o acompanhamento ao atualizar a página. Garantir que duas confirmações da mesma correção produzam uma única nota persistida. [Serviço atual](../../src/modules/processing/service.ts), [rotas de processamento](../../src/app/api/processing-jobs).
- Vincular documentos, respostas e recortes à conta que os enviou. Compartilhar apenas análises verificadas de conteúdo autorizado e sem dados individuais. A validação no servidor determina o que pode ser aplicado ao cálculo ou reaproveitado entre provas.

## Sequência de implementação

| Etapa | Trabalho | Condição para avançar |
| --- | --- | --- |
| 1. Medição inicial | Instrumentar recebimento, identificação, leitura por documento, espera do servidor, IA, persistência e exibição da nota. Montar o conjunto de referência com correções esperadas conferidas | Medições atuais reproduzíveis e comparação por formato, caminho e aparelho |
| 2. Caminho da nota | Isolar o cálculo das tarefas secundárias, usar texto nativo antes de OCR, paralelizar etapas independentes e reaproveitar catálogo, gabaritos e regras válidos | Nota coincide com a referência, inclusive anuladas, gabaritos diferentes e regras específicas |
| 3. Navegador e cartão | Identificação inicial no aparelho, leitura fora da interface principal, transferência para o extrator e persistência de progresso e marcações | Cartão abre cedo, envio funciona durante a leitura, e transferência ou recarga preservam o estado |
| 4. Dúvidas e cota | Implementar verificações, lotes pequenos, cache de conteúdo verificado, reserva atômica e conferência manual | A correção legível usa zero chamadas à IA. Ambiguidade, concorrência, reutilização e esgotamento têm testes próprios |
| 5. Validação integrada | Comparar com a medição inicial, rodar as verificações do projeto e inspecionar a jornada em desktop, tablet e celular | A nota está correta, a meta de referência passa e os casos lentos explicam a demora |

## Protocolo de validação

- Preparar amostras Cebraspe, FGV, FCC e Vunesp, com respostas de certo ou errado e múltipla escolha, provas digitais, digitalizadas e fotos. Incluir itens anulados, respostas em branco, gabarito digital curto, caderno com ordem diferente, arquivo misto e prova com regra própria. Usar amostras autorizadas ou sintéticas, com resultado de referência conferido antes da medição.
- Cobrir entradas por texto, foto/PDF e cartão digitado, provas novas e reaproveitadas, navegador com e sem cache, encaminhamento ao servidor, celular menos potente e computador. Registrar aparelho, versão do navegador, tamanho e número de páginas, formato, ambiente, caminho de processamento e uso de IA. Usar ambiente de teste com configuração representativa do serviço em operação.
- Começar o cronômetro quando chega o último dado necessário, após o envio dos arquivos. No cartão, começar quando o usuário envia as marcações. Para dados reaproveitados, usar o envio da última entrada solicitada ou a confirmação de correção quando os dados já estiverem disponíveis. Encerrar quando a nota final persistida aparecer na interface. Medir também o tempo para abrir o cartão.
- Fixar previamente um conjunto representativo de pelo menos 20 correções automáticas de até 120 questões. Exigir conclusão correta em até 8 segundos em pelo menos 95% delas. Resultados automáticos incorretos, erros e tempos acima de 8 segundos contam como falha. Reportar os tempos por formato, aparelho e caminho. Medir provas maiores separadamente.
- Definir antecipadamente amostras de conferência humana e de cota esgotada. Na conferência, medir separadamente o tempo até o pedido e o tempo da resposta do usuário até a nota. Na cota esgotada, verificar o encerramento da tentativa dependente de IA e a orientação de tentar no próximo dia. Registrar também qualquer pedido inesperado de conferência nas amostras automáticas como falha do conjunto de referência.
- Verificar no navegador o aviso de atraso, a justificativa vinculada à etapa real, a distinção entre resultado parcial e nota final e a conservação das marcações quando o cartão é enviado durante a leitura. Testar reinício do processamento, envio repetido e uso concorrente da cota. Conferir isolamento entre contas e impedir reaproveitamento de dados individuais.

## Estado da intervenção

Implementação concluída nas 5 etapas (medição inicial, caminho rápido da nota, navegador e cartão antecipado, dúvidas/cache verificado/reserva atômica de cota e validação integrada). Evidências de baseline em [EXAM_CORRECTION_LATENCY_BASELINE.md](../audit/EXAM_CORRECTION_LATENCY_BASELINE.md) e validação final em [EXAM_CORRECTION_LATENCY_VALIDATION.md](../audit/EXAM_CORRECTION_LATENCY_VALIDATION.md).

### Regressão de OCR em caderno digitalizado

Um PDF de 11 páginas mantinha imagens de todo o caderno nos recursos compartilhados. Ao separar a primeira página, o extrator carregava também imagens que ela não usava e montava um lote de 1.512 KiB. O extrator agora tenta remover recursos de imagem não usados quando o lote excede o limite. A mesma divisão é usada no OCR de PDFs inteiros e no OCR seletivo de PDFs mistos.

O caderno original gerou quatro lotes de 309 a 471 KiB. As 11 páginas tiveram renderização idêntica à do original e o gabarito associado retornou 50 itens com a leitura nativa. O teste de regressão cobre recursos compartilhados e páginas não consecutivas. A validação local cobriu a preparação do caderno e a leitura do gabarito. O tempo da correção completa com o serviço externo ainda precisa ser medido para esse caso.

Após o envio dos quatro lotes ao OCR externo, o extrator retornou 32 de 50 questões. A inspeção do caderno confirmou que várias das questões ausentes começavam na faixa de 38 pontos descartada no topo. O extrator de múltipla escolha passou a preservar essa faixa e a aceitar o número seguido de ponto e letra maiúscula quando o OCR omite o espaço. Os testes reproduzem as duas formas de numeração no topo de um PDF de duas colunas. A questão 16 fica fora dessa faixa e o diagnóstico disponível não traz a sua leitura original. A validação das 50 questões requer nova execução com o OCR externo.

### Plano para recuperar as questões 14 e 24

**Estado.** Planejado. A última execução informou 48 de 50 questões, sem os itens 14 e 24. O OCR concluiu os quatro lotes e produziu 39.817 caracteres. A prova traz a questão 14 no topo esquerdo da quarta página do arquivo e a 24 no topo direito da sexta. O diagnóstico disponível tampouco mostra como o OCR escreveu esses dois números ou separou suas linhas.

**Causa reproduzida para a ausência de recuperação.** O PDF original tem 11 páginas e nenhum texto nativo útil. Quando o OCR retorna um PDF pesquisável sem acionar a alternativa de texto simples, o extrator pode escolher a lista original de 11 textos vazios ao montar os trechos para resgate. A lista tem elementos, portanto a condição atual a considera utilizável. Em teste controlado com o PDF original e OCR simulado, duas lacunas produziram zero trechos. Ao desconsiderar a lista vazia na simulação, as mesmas lacunas geraram um trecho com as páginas correspondentes. Isso explica um caminho em que o Gemini fica sem dados mesmo que esteja configurado. A contagem do diagnóstico, isoladamente, também não identifica o estado da chave ou da cota.

| Ordem | Trabalho | Como conferir |
| --- | --- | --- |
| 1. Corrigir a fonte dos trechos | No [extrator](../../services/extractor/app.py), reaproveitar o texto por página do material que foi efetivamente lido. Após OCR em PDF inteiro, usar o PDF pesquisável ou o texto por página do OCR. Em PDF misto, usar o texto nativo das páginas digitais e o OCR das páginas escaneadas. Validar a presença de texto útil por página e preservar os índices mesmo quando uma página está vazia. Fazer a busca só quando houver lacuna. | Uma regressão local reproduz o caminho do PDF pesquisável sem alternativa de texto simples. Quando há conteúdo suficiente, todas as lacunas têm trecho associado à página correta. Cobrir também PDF digital, PDF misto e página sem texto aproveitável. |
| 2. Identificar a perda na leitura das questões 14 e 24 | Reexecutar em desenvolvimento e comparar o número, as coordenadas das palavras e a sequência das linhas com as duas regiões do PDF original. Conferir também as questões vizinhas para descobrir se algum texto foi anexado à alternativa errada. Ajustar o [extrator de múltipla escolha](../../services/extractor/extractors/multiple_choice.py) de acordo com a falha observada. Se necessário, reler somente as regiões afetadas usando dados já disponíveis do OCR antes de solicitar outra leitura. | Uma amostra de teste reproduz o padrão confirmado. A regra recupera a questão sem confundir números de alternativas, listas, datas ou elementos da coluna vizinha. Provas digitais e cadernos de uma coluna continuam passando. |
| 3. Recuperar dúvidas com Gemini e validar a origem | No [serviço de processamento](../../src/modules/processing/service.ts), enviar apenas os trechos ou recortes dos itens ainda pendentes, com o número e a página. Agrupar somente trechos que se sobrepõem e respeitar a cota existente. Conferir a correspondência do retorno com o documento, incluindo o enunciado, as alternativas e a ordem. Proteger as questões já extraídas contra substituições sem evidência. | Gemini recebe apenas lacunas persistentes. A resposta com número incorreto, alternativa ausente ou texto sem correspondência fica pendente. Os testes distinguem falta de trecho, IA indisponível ou sem chave, cota bloqueada, chamada que falhou e recuperação concluída. A contagem de chamadas efetivas fica separada dos lotes bloqueados antes do envio. |
| 4. Preservar o progresso e permitir conferência | Se a leitura continuar insuficiente, manter as questões já capturadas e as marcações do usuário. Aproveitar a revisão existente para exibir os trechos solicitados e aceitar a conferência das questões pendentes. Bloquear a nota final enquanto a dúvida puder alterar a pontuação e seguir o aviso de cota para tentativas dependentes de IA. Após 8 segundos, identificar a etapa em andamento. | Ao resolver uma lacuna e retomar a correção, as questões anteriores e as marcações permanecem. Uma questão sem leitura suficiente nunca acaba registrada como resposta em branco, questão anulada ou questão completa. |

**Aceite para este caderno.** Conferir as 50 questões únicas com o original em ambiente de desenvolvimento, incluindo enunciados, alternativas, ordem e página das questões 14 e 24. Revisar também as vizinhas 13, 15, 23 e 25 para detectar conteúdo deslocado. Usar o gabarito correto e um cartão de teste com nota calculada de forma independente. Repetir com Gemini disponível e indisponível, registrando as questões resolvidas automaticamente, as pendências, as chamadas de OCR e de IA e o tempo até a nota ou o pedido de conferência. O caderno só conta como sucesso automático quando as 50 questões conferem e a nota bate. Validar o tempo na amostra já definida para a meta de 95% em até 8 segundos. Manter o PDF e o retorno bruto do OCR fora do Git e usar uma amostra sintética e sanitizada nos testes versionados.

**Implementação e evidências locais.**

- A regressão do PDF pesquisável falhava com zero janelas e passou a enviar o texto das páginas corretas. Há cobertura também para número isolado no topo da coluna e para páginas sem texto que não devem gerar o envio de outro trecho.
- O serviço compara a proposta do Gemini com o bloco numerado no texto do OCR. Propostas sem correspondência são encaminhadas para revisão. O teste com 48 de 50 questões verifica a rejeição de uma proposta inventada, a preservação de um enunciado vizinho e das respostas do usuário, o bloqueio da nota final e a transição de 49 pontos parciais para 50 após a conferência.
- O navegador abriu e salvou a questão pendente em 1440, 768 e 390 pixels usando respostas de teste da API e PGlite local. Os testes de integração verificaram a gravação e a nota no backend.
- A suíte do extrator passou com 62 testes e a suíte unitária e de integração passou com 218. O build local também passou. A verificação global de formatação apontou arquivos fora do escopo e dependências Python locais, que não foram reformatados.
- A causa específica da perda das questões 14 e 24, a extração correta de todas as 50 e o tempo total deste caderno permanecem pendentes de uma execução externa com chave de OCR e, se necessário, Gemini. A simulação não mede o tempo dos provedores.
