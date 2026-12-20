# Requisitos Não Funcionais — `NON_FUNCTIONAL_REQUIREMENTS.md`

Este documento estabelece **14 requisitos não funcionais mensuráveis (`NFR-001` a `NFR-014`)** abrangendo desempenho, responsividade, acessibilidade, segurança, privacidade, confiabilidade e manutenibilidade, calibrados para uma arquitetura **Next.js (Vercel) + Neon PostgreSQL** no escopo de MVP.

---

## 1. Performance e Eficiência (`NFR-001` a `NFR-003`)

| ID | Categoria | Requisito e Meta Realista (MVP) | Forma de Medição / Validação |
| --- | --- | --- | --- |
| `NFR-001` | Performance — Páginas e Dashboard | Carregamento inicial (LCP) das páginas autenticadas em até **2,5 s** em conexão banda larga padrão (excluindo eventual cold start inicial do banco em scale-to-zero) e resposta p95 das consultas agregadas do dashboard em até **500 ms** para base de até **10.000 questões** por usuário. | Lighthouse/Web Vitals em preview da Vercel + benchmark de queries `EXPLAIN ANALYZE` com seed de 10.000 questões. |
| `NFR-002` | Performance — Importação JSON | Validação/prévia de um lote de até **200 questões** concluída em até **1,5 s** e gravação transacional (bulk insert) concluída em até **3,0 s** no backend, evitando timeouts de funções serverless. | Testes automatizados de integração com arquivo JSON realista de 200 questões cronometrando tempo de resposta do endpoint. |
| `NFR-003` | Performance — Árvore, Gráficos e Paginação | Expansão/colapso de nós na árvore de taxonomia percebida como instantânea (**< 100 ms** de interação de UI), renderização de gráficos em até **300 ms** após recebimento dos dados agregados e paginação obrigatória (**20 a 50 itens por página**) em listagens de questões e histórico de provas. | Inspeção DevTools/Playwright com árvore de 500+ nós e listagem paginada de 2.000+ questões. |

---

## 2. Responsividade e Acessibilidade (`NFR-004` a `NFR-005`)

| ID | Categoria | Requisito e Meta Realista (MVP) | Forma de Medição / Validação |
| --- | --- | --- | --- |
| `NFR-004` | Responsividade | Interface plenamente utilizável e sem overflow horizontal (`scrollWidth <= clientWidth`) em **Desktop (`1440px`)**, **Tablet (`768px`)** e **Smartphone (`390px`)**: sidebar fixa em desktop, menu/drawer colapsável em tablet/mobile, tabelas adaptadas em scroll controlado ou cards empilhados e árvore profunda com indentação contida ou navegação por breadcrumb em telas estreitas. | Inspeção visual obrigatória no navegador (`/browser` e Playwright) nas larguras `1440px`, `768px` e `390px` em todos os fluxos principais. |
| `NFR-005` | Acessibilidade (WCAG 2.2 AA) | Aderência à referência **WCAG 2.2 Nível AA**: contraste mínimo de **4.5:1** para texto normal e **3:1** para elementos gráficos/grandes; navegação completa por teclado (`Tab`, `Enter`, `Space`, setas na árvore, `Esc` em modais); foco visível; HTML semântico e rótulos associados (`label`/`aria-*`); mensagens de erro descritivas vinculadas ao campo; nunca depender apenas de cor para indicar acerto/erro/branco/anulada; gráficos acompanhados de resumo ou tabela acessível alternativa. | Auditoria automatizada (`axe-core`/Lighthouse Accessibility ≥ 90) + checklist manual de navegação por teclado. |

---

## 3. Segurança, Privacidade e SEO (`NFR-006` a `NFR-009`)

| ID | Categoria | Requisito e Meta Realista (MVP) | Forma de Medição / Validação |
| --- | --- | --- | --- |
| `NFR-006` | Segurança — Autenticação, Sessão e Isolamento | Todas as rotas de aplicação e APIs privadas exigem sessão autenticada válida em cookie `HttpOnly`, `Secure` (produção) e `SameSite=Lax`. Toda operação de leitura/escrita filtra obrigatoriamente por `user_id` extraído da sessão no servidor (prevenção de IDOR) e valida propriedade de chaves estrangeiras relacionadas. | Testes de integração tentando acesso não autenticado (esperado `401`) e acesso cruzado entre usuário A e usuário B (esperado `403`/`404`). |
| `NFR-007` | Segurança — Ingestão de Dados e Sanitização | Todo payload JSON é validado no backend com schema estrito, limite de tamanho de arquivo (**2 MB**), limite de questões por lote (**300 questões**) e limite anti-abuso de profundidade por caminho (**20 níveis**, mantendo flexibilidade prática ilimitada para editais reais). Textos importados (enunciados, comentários, nomes) são renderizados com escape seguro contra XSS. | Testes unitários e de integração com payloads acima do limite, JSON malformado, profundidade abusiva e strings contendo `<script>` / `javascript:`. |
| `NFR-008` | Privacidade e Políticas de Indexação (SEO) | Todas as rotas internas autenticadas devem retornar metadados `robots: noindex, nofollow` e cabeçalho `X-Robots-Tag: noindex, nofollow`, impedindo indexação pública dos dados do candidato. Eventual página pública de apresentação deverá possuir metadados semânticos (`title`, `description`, OpenGraph) e `robots.txt` bloqueando prefixos privados. | Inspeção de cabeçalhos HTTP, meta tags HTML e `robots.txt` em build de produção/preview. |
| `NFR-009` | Proteção de Credenciais, Auditoria e Backups | Segredos (banco, auth) armazenados exclusivamente em variáveis de ambiente protegidas (Vercel Env Vars / `.env.local` ignorado por `.gitignore`), nunca expostos ao bundle cliente (`NEXT_PUBLIC_*`) ou logs. Operações sensíveis (exclusão de prova, retificação de gabarito, importação) registradas com timestamp; backups e point-in-time recovery apoiados pelos recursos gerenciados do Neon PostgreSQL. | Revisão de `.gitignore`, varredura de bundle/logs, verificação de configuração de retenção/backup do projeto Neon. |

---

## 4. Confiabilidade e Integridade (`NFR-010` a `NFR-011`)

| ID | Categoria | Requisito e Meta Realista (MVP) | Forma de Medição / Validação |
| --- | --- | --- | --- |
| `NFR-010` | Confiabilidade — Transações ACID e Consistência | Operações compostas (importação JSON, movimentação/mesclagem de taxonomia, exclusão de prova, retificação com recálculo) executam dentro de transações ACID do PostgreSQL: em qualquer erro intermediário ocorre rollback completo sem dados órfãos ou métricas divergentes. | Testes de integração simulando falha no meio da transação e verificando estado inalterado no banco. |
| `NFR-011` | Confiabilidade — Anti-Duplicidade e Rastreabilidade | O sistema impede duplicidade de número de questão na mesma prova (constraint única no banco), identifica reenvios idênticos de importação por hash do payload e mantém vínculo entre questões/provas e o lote de importação de origem, além de trilha de alterações relevantes. | Testes de constraint no PostgreSQL e testes de reimportação do mesmo payload JSON. |

---

## 5. Manutenibilidade e Evolução (`NFR-012` a `NFR-014`)

| ID | Categoria | Requisito e Meta Realista (MVP) | Forma de Medição / Validação |
| --- | --- | --- | --- |
| `NFR-012` | Manutenibilidade Modular | Regras críticas de negócio (Assessment Engine, normalização e roll-up da taxonomia, validação semântica do JSON) devem residir em módulos puros desacoplados de UI e framework, permitindo evolução e reuso seguro. | Revisão de arquitetura/código verificando ausência de imports de React/Next em `src/domain/*`. |
| `NFR-013` | Testabilidade e Qualidade Contínua | Pipeline CI executando automaticamente lint, typecheck (`strict`), testes unitários (cobertura mínima de **90%** no Assessment Engine e lógica de roll-up), testes de integração críticos e build de produção a cada Pull Request. | Execução verde obrigatória no GitHub Actions antes de merge. |
| `NFR-014` | Versionamento de Contratos e Migrations | O contrato JSON de importação deve ser explicitamente versionado (`schemaVersion`, iniciando em `"1.0"`) com compatibilidade documentada, e toda alteração de banco deve ocorrer exclusivamente via migrations versionadas e auditáveis. | Presença de campo obrigatório `schemaVersion` validado pelo backend e pasta de migrations SQL versionada no Git. |
