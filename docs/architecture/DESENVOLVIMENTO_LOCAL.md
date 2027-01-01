# Desenvolvimento local do Concurso Analytics

Use o checkout original `C:/Users/SnyX/Documents/dev/analysis-of-competitive-examinations`. O perfil de desenvolvimento inicia o Next.js e o extrator Python em portas locais. O banco, os uploads e as contas ficam neste computador.

## Preparação

Use Node conforme [.nvmrc](../../.nvmrc) e Python 3.12. Abra o Prompt de Comando (CMD) na raiz do projeto. Os comandos também funcionam digitados no PowerShell, inclusive com execução de scripts PowerShell bloqueada.

```bat
cd /d "C:\Users\SnyX\Documents\dev\analysis-of-competitive-examinations"
```

No PowerShell, use `cd` sem `/d` para abrir a pasta. Se as dependências do Node ainda não estiverem instaladas, rode uma vez

```bat
npm.cmd ci
```

## Iniciar e verificar

No mesmo terminal, execute

```bat
npm.cmd run dev:local
```

O comando inicia o Next.js e o extrator Python juntos. Aguarde `Ready` e `Uvicorn running`. Ele usa o ambiente Python de `services/extractor/.venv` ou `poc/.venv` se algum já estiver funcional. Se precisar, cria o ambiente do extrator e roda o pip na primeira execução. A instalação de dependências pode exigir internet.

O perfil é configurado em [scripts/dev-local.mjs](../../scripts/dev-local.mjs). O comando cria ou reaproveita os segredos em `.env.dev-secrets.local`, ignorado pelo Git. Os valores do perfil são passados aos processos, e o `.env.local` existente permanece disponível para os outros comandos.

Abra a [verificação do extrator](http://127.0.0.1:8000/health) e a [verificação do banco](http://localhost:3000/api/health) no navegador. O extrator deve indicar `ok: true` e o banco, `driver: pglite_local` e `status: connected`. A primeira abertura aplica as migrações automaticamente e pode demorar alguns segundos. Para encerrar os dois servidores, pressione `Ctrl+C` no terminal.

## Dados locais e teste de prova

1. Abra [o cadastro local](http://localhost:3000/register) e crie uma conta de teste. O banco deste perfil tem contas, catálogo e histórico próprios.
2. Abra [Adicionar Prova](http://localhost:3000/provas/nova), envie um caderno e gabarito digitais e informe suas marcações em texto ou pelo cartão. O fluxo de importação JSON também pode ser testado localmente.
3. Para verificar o extrator com material de referência, use o caderno e o gabarito do INSS 2016 em `poc/fixtures/inss-2016`, quando disponíveis. São 120 questões no caderno e 120 itens no gabarito.

| Item | Onde fica ou como funciona |
| --- | --- |
| Banco | `.data/pglite-dev-local`, separado de outros bancos locais e do Neon. |
| Uploads | `.tmp/uploads`, conforme o provedor local já usado pelo projeto. |
| Classificação | Modo `mock`, com resultados simulados para desenvolvimento e sem chave Gemini. |
| OCR | O OCR.space está desativado. O extrator lê texto nativo. Cadernos somente digitalizados, incluindo o caso de 50 questões, podem parar na leitura com o perfil atual. |
| Folha marcada | A leitura de marcações suportadas usa o extrator local. Se a folha não puder ser lida, use texto ou cartão para testar a correção. |
| Administração | O cadastro cria conta comum. O script existente `seed-admin.mjs` exige PostgreSQL via variável de conexão. Ele não faz parte do fluxo com PGlite. |

Use este perfil para testar alterações de código localmente. A implantação na Vercel, o Render, a publicação automática do acervo e os serviços de IA e OCR externos ficam fora dessa rotina.
