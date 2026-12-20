# Visão do Produto — `PRODUCT_VISION.md`

## 1. Declaração de Visão

Construir uma **plataforma web de diagnóstico de aprendizagem para concursos públicos** que transforma resultados brutos de provas e simulados em inteligência estruturada por matéria, assunto e subassunto de profundidade arbitrária — permitindo que o candidato entenda com precisão matemática onde acerta, onde erra, onde se abstém e como evolui ao longo do tempo.

O produto **não é um simples contador de acertos e erros**, nem um gerador de provas. É um **sistema analítico de pós-prova e gestão estratégica de estudos** orientado por dados verificáveis.

---

## 2. O Problema Resolvido

Após realizar uma prova oficial ou um simulado, o candidato a concursos públicos enfrenta um ciclo manual fragmentado e propenso a erros:

1. Conferir resposta por resposta contra o gabarito oficial (e posteriormente contra retificações de gabarito e anulações da banca).
2. Aplicar manualmente regras de pontuação que variam drasticamente entre bancas (ex.: pontuação simples, penalização por erro no modelo Cebraspe, pesos diferenciados por disciplina).
3. Classificar cada questão por matéria, assunto e subassunto — frequentemente usando planilhas rígidas com apenas 1 ou 2 colunas que não refletem a profundidade real dos editais.
4. Consolidar manualmente estatísticas entre vários simulados para descobrir se uma melhora é real ou efeito de variação na quantidade de questões.
5. Decidir o que revisar com base em percepção subjetiva ("acho que vou mal em Previdenciário"), em vez de identificar o ponto exato de falha (ex.: *Direito Previdenciário → Benefícios → Benefícios em espécie → Salário-família → Requisitos para concessão*).

### Proposta de Valor

A plataforma elimina o trabalho repetitivo de consolidação e substitui percepções subjetivas por **diagnóstico granular**:
- O usuário aproveita qualquer IA externa (ChatGPT, Gemini ou similar) para estruturar os dados da prova em um **JSON padronizado**.
- A plataforma **valida, revisa e persiste** esses dados com rigor transacional, calcula todos os resultados matematicamente no backend e entrega **dashboards, árvores expansíveis, histórico e comparações** confiáveis.

---

## 3. Objetivos Estratégicos do Produto (`OBJ-01` a `OBJ-10`)

Cada funcionalidade especificada no PRD deve contribuir diretamente para responder a uma ou mais das dez perguntas fundamentais do candidato:

| ID | Pergunta do Candidato | Objetivo Mensurável do Produto |
| --- | --- | --- |
| `OBJ-01` | *Qual é meu aproveitamento geral?* | Exibir aproveitamento global e por prova com fórmulas explícitas e transparentes. |
| `OBJ-02` | *Em quais matérias estou cometendo mais erros?* | Consolidar erros, acertos e percentuais por matéria com ordenação por criticidade. |
| `OBJ-03` | *Quais assuntos apresentam maior dificuldade?* | Permitir detalhamento analítico por assunto dentro de cada matéria. |
| `OBJ-04` | *Quais subassuntos precisam de revisão?* | Suportar navegação recursiva em taxonomia de profundidade variável e roll-up preciso até as folhas. |
| `OBJ-05` | *Em quais conteúdos meu desempenho está melhorando?* | Rastrear variação de desempenho por matéria e assunto entre provas ao longo do tempo. |
| `OBJ-06` | *Quais assuntos apresentam erros recorrentes?* | Destacar conteúdos com repetição de erros em múltiplas provas/simulados. |
| `OBJ-07` | *Quantas questões estou deixando em branco?* | Separar explicitamente questões em branco, anuladas e pendentes, exibindo taxa de resposta e abstenção. |
| `OBJ-08` | *Como evoluí entre simulados?* | Oferecer linha do tempo evolutiva e comparação estruturada entre provas com métricas comparáveis. |
| `OBJ-09` | *Qual é minha pontuação conforme a regra de cada prova?* | Calcular pontuação bruta e líquida com motor configurável por prova/banca (incluindo penalização e política de anulações). |
| `OBJ-10` | *Onde devo concentrar meus esforços de estudo?* | Reunir indicadores confiáveis, filtros combinados e priorização de revisão em uma experiência privada, rápida e responsiva. |

---

## 4. Público-Alvo e Modelo de Uso

### Público Inicial (MVP)
- **Perfil:** Candidato individual em preparação contínua para concursos públicos (uso pessoal), habituado a realizar provas anteriores e simulados periódicos e a utilizar ferramentas de IA (ChatGPT/Gemini) como apoio nos estudos.
- **Contexto de uso:** Sessões de análise aprofundada e importação de provas em **desktop (`1440px`)** e consultas rápidas de indicadores, revisões e diagnóstico em **tablet (`768px`)** e **smartphone (`390px`)**.

### Evolução Prevista (Multi-Tenant Ready)
Embora o MVP atenda ao uso individual sem recursos colaborativos, de equipes, turmas ou gestão institucional, a plataforma **nasce preparada para múltiplos usuários independentes**:
- Autenticação obrigatória e proteção das rotas internas.
- Associação explícita de todos os registros de domínio ao usuário proprietário (`user_id`).
- Isolamento absoluto de provas, questões, taxonomia e histórico por usuário.
- Nenhuma premissa de "usuário único global" (singleton) no modelo de dados ou na API.

---

## 5. Princípios Norteadores do Produto

1. **Rigor Matemático Acima de Conveniência:** Nenhum cálculo de desempenho é delegado à IA externa. O backend é a única fonte da verdade para resultados e pontuações.
2. **Profundidade Taxonômica Sem Limites Artificiais:** O edital dita a profundidade dos assuntos, não a limitação do software.
3. **Sem Erros Silenciosos:** Campo ausente não vira "em branco"; categoria desconhecida não é associada silenciosamente; importação com falha nunca grava prova pela metade.
4. **Privacidade por Padrão:** Desempenho em concursos é dado pessoal sensível ao candidato; áreas internas são autenticadas e bloqueadas contra indexação pública.
5. **Escopo Enxuto no MVP:** Entregar com excelência o ciclo *Cadastrar/Importar JSON → Validar → Consolidar na Taxonomia → Analisar e Comparar* antes de adicionar automações secundárias.
