# Simulador de Nota de Corte, Classificação e Cenários de Convocação

> **Status do Item de Backlog:** **Implementado no Marco 9.1 (`feat/cutoff-simulator`)** — ver [CUTOFF_SIMULATOR_IMPLEMENTATION.md](file:///c:/Users/SnyX/Documents/dev/analysis-of-competitive-examinations/docs/architecture/CUTOFF_SIMULATOR_IMPLEMENTATION.md) e [ADR-012](file:///c:/Users/SnyX/Documents/dev/analysis-of-competitive-examinations/docs/architecture/decisions/ADR-012-historical-contests-and-cutoff-simulator.md).
> *(Nota histórica: este documento foi redigido no Marco 9 antes da abertura do Marco 9.1 e é preservado como registro de concepção do produto.)*

---

## 1. Objetivo

Permitir que, em uma evolução futura da plataforma, o candidato contextualize a pontuação obtida em uma prova ou simulado frente a **dados históricos verificáveis de concursos públicos anteriores** (notas de corte oficiais, listas públicas de classificação e histórico de convocações/nomeações), oferecendo análise de cenários transparente e fundamentada em fontes documentais.

---

## 2. Problema que Pretende Resolver

Mesmo após conhecer seu aproveitamento percentual e sua pontuação líquida exata conforme as regras da banca, candidatos frequentemente têm dificuldade para responder perguntas práticas de posicionamento competitivo:
- *"Como minha pontuação nesta prova anterior se posicionaria em relação à nota de corte oficial publicada naquele certame?"*
- *"Considerando a distribuição pública de notas daquele concurso, cargo e localidade, em qual faixa aproximada de classificação essa nota ficaria?"*
- *"Histórica e documentalmente, quantos aprovados além das vagas imediatas foram convocados durante a validade daquele concurso?"*

Sem uma ferramenta estruturada e com ressalvas metodológicas claras, candidatos recorrem a planilhas informais sem fonte verificável ou tiram conclusões equivocadas ao comparar certames com regras, concorrência e níveis de dificuldade distintos.

---

## 3. Distinções Fundamentais Obrigatórias

O futuro módulo deverá separar estruturalmente — na modelagem, nos cálculos e na interface — **três análises distintas que jamais podem ser tratadas como equivalentes**:

1. **Posicionamento frente a Nota de Corte Histórica:**
   - Compara a nota obtida pelo usuário (sob a mesma regra e escala da prova de referência) com notas de corte oficialmente publicadas em editais/resultados anteriores (ex.: corte para correção de discursiva, corte das vagas imediatas ou corte do cadastro de reserva).
   - *Ressalva obrigatória:* Atingir ou superar a nota de corte de um concurso passado **não significa** aprovação automática em um concurso futuro, pois dificuldade da prova, abstenção, número de inscritos e composição da banca variam a cada certame.
2. **Estimativa de Faixa de Classificação:**
   - Quando houver distribuição pública verificável dos resultados finais dos candidatos classificados para determinado concurso/cargo/localidade/modalidade, estima uma **faixa de posição** (intervalo, não posição exata garantida).
   - *Ressalva obrigatória:* Uma faixa estimada em simulação pessoal **não equivale** a uma classificação oficial homologada nem substitui critérios legais de desempate (idade, disciplinas de maior peso, títulos, fases discursivas/práticas).
3. **Análise de Cenários de Convocação / Nomeação:**
   - Contextualiza uma faixa de classificação diante do histórico documental do órgão: vagas imediatas previstas em edital, cadastro de reserva homologado, nomeações efetivadas ao longo do prazo de validade (e eventual prorrogação) e aproveitamento de lista.
   - *Ressalva obrigatória:* Histórico passado de nomeações depende de orçamento público, vacâncias, limites fiscais (LRF) e decisões administrativas; portanto, **nenhuma convocação futura pode ser prometida ou garantida** com base em chamadas anteriores.

---

## 4. Fluxos de Utilização Imaginados

### A. Contextualização na Própria Prova Avaliada
- Na página de resultado/detalhe de uma avaliação correspondente a uma prova oficial anterior (`OFFICIAL_CONTEST` / `PAST_EXAM`), exibir um painel complementar opcional quando houver registro histórico verificado para aquele mesmo concurso, cargo, especialidade e localidade.

### B. Página Dedicada de Simulação de Cenários
- Área específica onde o usuário informa ou seleciona:
  - Concurso e ano de referência;
  - Órgão / entidade;
  - Cargo e especialidade (quando aplicável);
  - Localidade, UF ou macrorregião de lotação;
  - Modalidade de concorrência legitimamente suportada pelos documentos oficiais (ampla concorrência, cotas legais previstas no respectivo edital);
  - Pontuação obtida (importada de uma avaliação própria compatível ou informada manualmente dentro da escala oficial do edital).

### C. Consulta de Notas de Corte Oficiais
- Exibição comparativa da nota do usuário frente aos marcos documentados do certame (mínimo eliminatório por matéria/bloco, cláusula de barreira para fase seguinte, corte das vagas imediatas e último classificado homologado).

### D. Estimativa de Faixa de Classificação
- Quando a base histórica contiver a curva ou tabela pública de notas homologadas, apresentação de faixa estimada (ex.: intervalo entre percentis ou posições adjacentes), destacando critérios de desempate e fases não contempladas na prova objetiva (títulos, discursiva, TAF, curso de formação).

### E. Cenários Históricos de Convocação
- Linha do tempo documental do certame de referência mostrando: vagas imediatas do edital, total de classificados homologados, nomeações publicadas por período, status do prazo de validade e fonte oficial (DOU/DOE/DOM, portal da banca ou transparência do órgão).

---

## 5. Dados Históricos Potencialmente Necessários

Para operar com integridade, cada registro histórico futuro precisará de rastreabilidade documental explícita:

| Grupo | Campos Potenciais |
| --- | --- |
| **Identificação do Certame** | Concurso, órgão, banca organizadora, ano, número/código do edital, prazo de validade e eventual prorrogação. |
| **Recorte da Vaga** | Cargo, especialidade/área, localidade/região de lotação, modalidade de concorrência conforme edital. |
| **Escala e Regras** | Escala máxima da prova objetiva, pesos por bloco/matéria, mínimos eliminatórios, existência de fases adicionais (discursiva, títulos, prática). |
| **Quantitativos e Cortes** | Vagas imediatas, cadastro de reserva previsto, inscritos (quando divulgado), nota de corte por etapa, quantidade de candidatos classificados/homologados. |
| **Resultados e Chamadas** | Distribuição ou lista pública de pontuações finais homologadas (sem exposição indevida de dados pessoais sensíveis), histórico cronológico de convocações/nomeações e vacâncias/desistências documentadas. |
| **Governança e Proveniência** | Fonte oficial e link/referência documental, data da publicação original, data da última verificação/atualização, status de completude e **grau de confiabilidade** (ex.: *Homologação Oficial*, *Parcial em Andamento*, *Apenas Nota de Corte*). |

> **Diretriz estrita:** Nunca presumir que todos esses campos estarão disponíveis para todos os concursos e jamais preencher lacunas com valores inventados ou gerados por IA sem fonte oficial verificável.

---

## 6. Dependências Externas e Fontes de Dados a Pesquisar Futuramente

1. **Fontes Primárias Oficiais:** Diário Oficial da União (DOU), Diários Oficiais Estaduais/Municipais, páginas oficiais de acompanhamento das bancas organizadoras (Cebraspe, FGV, FCC, Cesgranrio, Vunesp, Idecan, etc.) e portais de transparência/gestão de pessoas dos órgãos públicos.
2. **Curadoria e Ingestão Verificada:** Definição de pipeline administrativo ou curadoria versionada com validação de schema, citação obrigatória de fonte e verificação de compatibilidade de escala antes de vincular qualquer concurso a provas cadastradas.
3. **Aspectos Legais e LGPD:** Avaliação jurídica sobre uso exclusivo de estatísticas agregadas, notas de corte e curvas anônimas de pontuação (evitando redistribuição desnecessária de nomes/documentos de terceiros, mesmo quando provenientes de atos públicos).

---

## 7. Riscos de Interpretação e Necessidade de Validação Estatística

- **Risco de Falsa Equivalência de Escalas:** Comparar uma nota obtida em simulado com quantidade diferente de questões ou sem a nota da prova discursiva contra uma nota de corte final que incluía discursiva + títulos. *Mitigação:* Bloquear comparação direta quando a composição da nota oficial diferir da prova avaliada.
- **Risco de Extrapolação Indevida entre Anos:** Tratar a nota de corte de 2021 como garantia para o concurso de 2026. *Mitigação:* Exibir avisos metodológicos obrigatórios, intervalos de incerteza e contexto de cada certame.
- **Validação Estatística:** Qualquer interpolação de faixa de classificação em listas agregadas deverá ser validada estatisticamente (tratamento de empates em notas discretas, desvio em caudas superiores e tamanho mínimo de amostra homologada), proibindo regressões arbitrárias sem base empírica.

---

## 8. Compatibilidade Arquitetural Preservada no Marco 9 e Recomendação Modular

Durante a implementação do **Marco 9 (Histórico, Comparação e Evolução)**:
- Foram preservados e estruturados os metadados reais das provas (`contestName`, `board`, `institution`, `examYear`, `takenAt`, `originType` e regras completas de pontuação), sem misturar desempenho pessoal com classificações externas;
- Os snapshots históricos de avaliação (`exam_evaluations`) permanecem imutáveis e versionados com a escala exata de pontuação de cada prova;
- **Recomendação de Arquitetura Futura:** Implementar como um **módulo independente pós-MVP** (ex.: `src/modules/cutoff-simulator/`), acoplado apenas por leitura aos metadados da prova e ao resumo oficial do `AssessmentEngine`, mantendo o núcleo de diagnóstico de aprendizagem simples, rápido e 100% determinístico.
