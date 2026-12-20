import { expect, test } from '@playwright/test';

test.describe('Marco 6 — Importacao JSON e Prompt Mestre E2E', () => {
  test('bloqueia acesso anonimo a /imports e /api/imports/history', async ({ page, request }) => {
    await page.goto('/imports');
    await expect(page).toHaveURL(/\/login/);

    const apiRes = await request.get('/api/imports/history');
    expect(apiRes.status()).toBe(401);
    expect(apiRes.headers()['x-robots-tag']).toBe('noindex, nofollow');
  });

  test('fluxo completo: Prompt Mestre, exemplo invalido, colagem com resolucao de taxonomia, upload de arquivo .json e historico', async ({
    page,
  }, testInfo) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });

    const uniqueEmail = `imp-e2e-${testInfo.project.name}-${Date.now()}-${Math.floor(Math.random() * 10_000)}@example.com`;
    const password = 'SenhaImportacao#2026';

    // 1. Criar conta limpa e acessar /imports
    await page.goto('/register');
    await page.getByLabel('Nome').fill('Candidato Importador');
    await page.getByLabel('E-mail').fill(uniqueEmail);
    await page.getByLabel('Senha', { exact: true }).fill(password);
    await page.getByLabel('Confirmar senha').fill(password);
    await page.getByRole('button', { name: /Criar conta gratuita/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);

    await page.goto('/imports');
    await expect(
      page.getByRole('heading', { name: /Importação de Provas \(JSON\)/i }),
    ).toBeVisible();

    // 2. Acessar Prompt Mestre, copiar e carregar exemplo invalido
    await page.getByRole('tab', { name: /Prompt Mestre/i }).click();
    await expect(page.getByText(/Prompt Mestre para IA Externa/i)).toBeVisible();
    await page.getByRole('button', { name: /Copiar Prompt Mestre/i }).click();
    await expect(page.getByRole('button', { name: /Prompt copiado!/i })).toBeVisible();

    await page.getByRole('button', { name: /Inválido:/i }).click();
    await page.getByRole('button', { name: /Carregar exemplo no importador/i }).click();
    await page.getByRole('button', { name: /Validar e Pré-visualizar/i }).click();

    await expect(page.getByText(/erro\(s\) impeditivo\(s\)/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /Confirmar Importação/i })).toBeDisabled();

    // 3. Voltar, colar JSON valido com categoria desconhecida, resolver e confirmar
    await page.getByRole('button', { name: /Voltar e corrigir JSON/i }).click();

    const validPasteJson = JSON.stringify({
      schema_version: '1.0',
      prompt_version: '1.0.0',
      exam: {
        title: `Simulado Colagem ${testInfo.project.name}`,
        contest: 'INSS E2E',
        board: 'Cebraspe',
        taken_at: '2025-10-20',
        origin_type: 'OWN_SIMULATED',
        evaluation_mode: 'TRUE_FALSE',
        expected_question_count: 2,
      },
      questions: [
        {
          question_number: 1,
          question_type: 'TRUE_FALSE',
          statement: 'A seguridade social compreende saúde, previdência e assistência.',
          official_answer: { status: 'DEFINED', value: 'TRUE' },
          classification: {
            subject: 'Direito Previdenciário',
            topic_path: ['Seguridade Social', 'Princípios Constitucionais'],
          },
        },
        {
          question_number: 2,
          question_type: 'TRUE_FALSE',
          statement: 'Questão anulada para validação de pré-visualização.',
          official_answer: { status: 'VOID', value: null, notes: 'Anulada pela banca' },
          classification: { subject: null, topic_path: [] },
        },
      ],
    });

    await page.getByLabel(/Conteúdo JSON da prova/i).fill(validPasteJson);
    await page.getByRole('button', { name: /Validar e Pré-visualizar/i }).click();

    await expect(page.getByText(/Resolução de Classificações Desconhecidas/i)).toBeVisible();
    await page.getByRole('button', { name: /Criar ramo na taxonomia/i }).click();
    await expect(page.getByText(/Pronto para confirmar/i)).toBeVisible();

    await page.getByRole('button', { name: /Confirmar Importação/i }).click();
    await expect(page.getByText(/Importação Concluída com Sucesso/i)).toBeVisible();

    // 4. Testar envio por arquivo .json
    await page.getByRole('button', { name: /Nova Importação/i }).click();
    await page.getByRole('button', { name: /Enviar Arquivo \(\.json\)/i }).click();

    const fileJson = JSON.stringify({
      schema_version: '1.0',
      exam: {
        title: `Simulado Upload ${testInfo.project.name}`,
        taken_at: '2025-11-15',
        origin_type: 'PAST_EXAM',
        evaluation_mode: 'MULTIPLE_CHOICE',
      },
      questions: [
        {
          question_number: 1,
          question_type: 'MULTIPLE_CHOICE',
          statement: 'Assinale a alternativa correta sobre o salário-família.',
          options: [
            { key: 'A', text: 'Alternativa A' },
            { key: 'B', text: 'Alternativa B' },
            { key: 'C', text: 'Alternativa C' },
            { key: 'D', text: 'Alternativa D' },
          ],
          official_answer: { status: 'DEFINED', value: 'B' },
          classification: {
            subject: 'Direito Previdenciário',
            topic_path: ['Seguridade Social', 'Princípios Constitucionais'],
          },
        },
      ],
    });

    await page.getByLabel(/Selecione um arquivo \.json/i).setInputFiles({
      name: 'simulado-upload.json',
      mimeType: 'application/json',
      buffer: Buffer.from(fileJson, 'utf-8'),
    });
    await expect(page.getByText(/Arquivo selecionado: simulado-upload\.json/i)).toBeVisible();
    await page.getByRole('button', { name: /Validar e Pré-visualizar/i }).click();

    // Ja deve casar automaticamente com a categoria criada na importacao anterior!
    await expect(page.getByText(/Pronto para confirmar/i)).toBeVisible();
    await page.getByRole('button', { name: /Confirmar Importação/i }).click();
    await expect(page.getByText(/Importação Concluída com Sucesso/i)).toBeVisible();

    // 5. Consultar historico e abrir relatorio
    await page.getByRole('button', { name: /Ver no Histórico/i }).click();
    await expect(page.getByText(`Simulado Upload ${testInfo.project.name}`)).toBeVisible();
    await expect(page.getByText(`Simulado Colagem ${testInfo.project.name}`)).toBeVisible();
    await page
      .getByRole('button', { name: /Ver relatório/i })
      .first()
      .click();
    await expect(page.getByText(/Hash SHA-256/i)).toBeVisible();
    await page.getByRole('button', { name: 'Fechar', exact: true }).click();

    // Zero overflow horizontal
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow).toBe(false);
    expect(consoleErrors).toEqual([]);
  });
});
