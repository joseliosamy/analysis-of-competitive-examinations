# Premissas, Decisões e Pendências — `ASSUMPTIONS_AND_DECISIONS.md`

Este documento registra as premissas operacionais, as decisões funcionais e de produto tomadas autonomamente durante o Marco 1 (com suas justificativas e alternativas descartadas) e as pendências que merecem confirmação antes ou durante o Marco 2.

---

## 1. Premissas do Projeto

1. **Estado do Repositório (Marco 0):** O repositório não possui código pré-existente (`0` arquivos de aplicação). Todos os módulos descritos no PRD serão construídos do zero a partir dos próximos marcos, sem dívida legada a migrar.
2. **Fluxo Externo de IA no MVP:** O usuário utilizará ferramentas externas (ChatGPT, Gemini ou equivalente) para converter provas/gabaritos em JSON aderente ao contrato oficial da plataforma. Não há dependência nem custo de APIs de IA no MVP.
3. **Infraestrutura Alvo:** Hospedagem na Vercel e persistência no Neon PostgreSQL, validados no Marco 0 como adequados aos requisitos de hierarquia dinâmica, transações ACID e busca textual em português.
4. **Idioma Principal:** Interface, mensagens de erro, documentação de apoio ao usuário e busca textual padronizados em **Português do Brasil (`pt-BR`)**.
5. **Escala Inicial do Usuário:** Um candidato individual típico acumula entre 10 e 200 provas/simulados (1.000 a 20.000 questões) ao longo de sua preparação, com dezenas de matérias e centenas a poucos milhares de nós taxonômicos.

---

## 2. Decisões Adotadas (`DEC-01` a `DEC-12`)

| ID | Tema | Decisão Adotada | Justificativa | Alternativas Descartadas |
| --- | --- | --- | --- | --- |
| `DEC-01` | Política padrão para questões anuladas | Definir **`EXCLUDE_FROM_TOTAL`** como padrão ao criar uma prova, mantendo `AWARD_ALL` e `CUSTOM_POINTS` configuráveis. | Preserva a pureza pedagógica do Aproveitamento Geral (evita inflar o percentual de domínio com erros da banca) e alinha-se diretamente ao exemplo de aceite do produto, sem impedir simulação de editais que pontuam anuladas. | Adotar `AWARD_ALL` como padrão (misturaria pontos "dados" pela banca com domínio real do conteúdo). |
| `DEC-02` | Questões válidas sob `AWARD_ALL` | Mesmo quando `AWARD_ALL` está ativo para pontuação líquida, questões anuladas permanecem fora de $N_v$ (Questões Válidas) no cálculo do Aproveitamento Geral. | Mantém a regra inequívoca de que Aproveitamento Geral mede acertos reais sobre questões válidas, enquanto Pontuação Líquida reproduz a pontuação oficial do edital. | Somar questões anuladas como se fossem "acertos" no numerador e denominador do Aproveitamento Geral. |
| `DEC-03` | Distinção entre `BLANK` e campo ausente | Introduzir estado explícito **`PENDING`** para questões sem informação de resposta ou sem gabarito oficial (quando não anuladas), exigindo `answerState: "BLANK"` explícito para abstenção. | Evita que falhas de extração da IA externa distorçam a taxa de abstenção ou o aproveitamento do candidato. | Tratar qualquer `selectedAnswer: null` como questão em branco silenciosamente. |
| `DEC-04` | Tipo de questão no MVP | Suportar **`MULTIPLE_CHOICE`** (conjunto configurável de $k \ge 2$ alternativas, uma correta) e **`TRUE_FALSE`** (Certo/Errado). Excluir questões discursivas no MVP. | Auditoria do Marco 0 confirmou ausência de implementação prévia de discursivas; cobre integralmente provas objetivas brasileiras sem rigidez de 5 alternativas fixas. | Limitar múltipla escolha a 5 colunas fixas (`A`–`E`) ou incluir correção discursiva no MVP. |
| `DEC-05` | Tipos de origem de prova | Incluir campo `originType` com 5 opções: `OFFICIAL_CONTEST`, `OWN_SIMULATED`, `THIRD_PARTY_SIMULATED`, `PAST_EXAM` e `CUSTOM_EXAM`. | Permite ao candidato filtrar e comparar simulados próprios separadamente de concursos oficiais e provas anteriores. | Tratar todas as provas apenas como um tipo genérico único. |
| `DEC-06` | Classificação da questão no MVP | Exigir **classificação principal única** (`subject` + `path` + nó final) no MVP, desenhando a persistência pronta para futura extensão a classificações secundárias (`Could Have`). | Garante simplicidade de UX na importação/prévia e elimina risco imediato de contagem dupla sem engessar a evolução futura. | Exigir classificação multi-assunto complexa desde o primeiro dia ou fixar apenas 2 colunas (`topic`/`subtopic`). |
| `DEC-07` | Tratamento de questões não classificadas | Agrupar questões sem taxonomia sob entrada explícita **"Sem classificação"** e nunca misturá-las nas estatísticas de assuntos específicos. | Mantém a integridade do diagnóstico por assunto e dá visibilidade clara do que ainda precisa ser classificado. | Bloquear completamente a visualização da prova enquanto houver 1 questão sem assunto, ou jogar em um assunto "Outros" misturado à taxonomia real. |
| `DEC-08` | Tratamento de denominadores zero | Retornar `null` no backend e exibir `—` (`N/A`) com tooltip explicativo na interface. | Evita erros matemáticos (`NaN`/`Infinity`) e evita interpretar `0%` onde nenhuma questão foi respondida ou nenhuma questão é válida. | Retornar `0%` quando denominador for zero. |
| `DEC-09` | Comparação de provas heterogêneas | Priorizar **Aproveitamento (%)**, **Precisão (%)** e **Variação em pontos percentuais (`p.p.`)** na comparação, exibindo Pontuação Líquida acompanhada de sua escala máxima e regra. | Permite comparar um simulado Cebraspe de 120 itens com uma prova FGV de 70 questões sem distorção. | Comparar apenas soma bruta de pontos absolutos. |
| `DEC-10` | Mecanismo de busca no MVP | Utilizar exclusivamente recursos nativos do PostgreSQL (`to_tsvector('portuguese', ...)`, `pg_trgm` e consultas na árvore). | Atende plenamente o volume de dados do MVP com latência baixa e custo operacional zero adicional. | Integrar Elasticsearch, Algolia ou Meilisearch no MVP. |
| `DEC-11` | Nota líquida negativa | Permitir configuração `allowNegativeScore` por prova (padrão `true` para fidelidade diagnóstica em bancas com penalização, com opção `false` para aplicar piso `0,00`). | Atende tanto editais que zeram nota negativa por bloco quanto o diagnóstico real de quando o candidato perdeu mais pontos do que ganhou. | Fixar piso zero obrigatório (escondendo a gravidade de chutes excessivos) ou impedir piso zero. |
| `DEC-12` | Uso individual com isolamento multi-tenant | Exigir autenticação e associar 100% dos registros a `user_id` desde o MVP, sem construir recursos colaborativos/equipes agora. | Garante privacidade imediata e viabiliza abertura futura para múltiplos usuários sem reescrita do banco ou da API. | Criar sistema sem login (single-user global) ou construir gestão de turmas/equipes no MVP. |

---

## 3. Pendências em Aberto para Decisão no Marco 2 (`PEN-01` a `PEN-04`)

Nenhuma destas pendências bloqueia a especificação funcional do Marco 1, mas todas devem ser formalizadas na fase de arquitetura e design técnico (Marco 2):

| ID | Pendência | Impacto | Recomendação |
| --- | --- | --- | --- |
| `PEN-01` | **Provedor de Autenticação:** Escolher entre solução auto-hospedada no Neon (Auth.js v5 / Better Auth) ou serviço gerenciado (Clerk). | Define fluxo de cadastro/recuperação de senha e schema das tabelas de sessão. | **Auth.js v5 ou Better Auth** com adapter PostgreSQL/Drizzle para controle total de `users.id` sem lock-in tarifário; Clerk se priorizar menor esforço de telas de auth. |
| `PEN-02` | **ORM / Query Layer:** Escolher oficialmente entre **Drizzle ORM** e **Prisma ORM**. | Define sintaxe das migrations e facilidade para CTEs recursivas / `taxonomy_closure`. | **Drizzle ORM + `drizzle-kit`** pela transparência SQL, leveza em serverless e controle direto sobre consultas hierárquicas. |
| `PEN-03` | **Escopo da Política de Retenção de `raw_payload`:** Definir se o JSON bruto importado será mantido indefinidamente em `import_batches` ou apenas o resumo/metadados após período configurável. | Impacta consumo de armazenamento no Neon PostgreSQL para usuários com centenas de provas longas. | Manter `raw_payload` no MVP (JSON de 120 questões ocupa ~50–150 KB, custo desprezível) para máxima rastreabilidade e suporte a reprocessamento. |
| `PEN-04` | **Página Pública de Apresentação:** Confirmar se o MVP terá uma landing page pública indexável ou redirecionará a raiz `/` diretamente para login/dashboard. | Define necessidade de copy pública e configuração de SEO público além do `noindex` interno. | Iniciar com página pública enxuta de apresentação + acesso a login/cadastro (indexável) e manter toda a área autenticada com `noindex, nofollow`. |
