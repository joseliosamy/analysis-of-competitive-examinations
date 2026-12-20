import { expect, test } from '@playwright/test';

test.describe('Marco 7 — Motor de Avaliacao e Calculo de Desempenho E2E', () => {
  test('bloqueia acesso anonimo a /exams e /api/exams', async ({ page, request }) => {
    await page.goto('/exams');
    await expect(page).toHaveURL(/\/login/);

    const apiRes = await request.get('/api/exams');
    expect(apiRes.status()).toBe(401);
    expect(apiRes.headers()['x-robots-tag']).toBe('noindex, nofollow');
  });

  test('fluxo completo: prova importada -> registro/alteracao/branco -> persistencia -> conclusao -> resultado geral e taxonomia -> reabertura', async ({
    page,
  }, testInfo) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });

    const uniqueEmail = `assess-e2e-${testInfo.project.name}-${Date.now()}-${Math.floor(Math.random() * 10_000)}@example.com`;
    const password = 'SenhaAvaliacao#2026';

    // 1. Criar conta autenticada
    await page.goto('/register');
    await page.getByLabel('Nome').fill('Candidato Avaliador');
    await page.getByLabel('E-mail').fill(uniqueEmail);
    await page.getByLabel('Senha', { exact: true }).fill(password);
    await page.getByLabel('Confirmar senha').fill(password);
    await page.getByRole('button', { name: /Criar conta gratuita/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);

    // 2. Importar prova real via API autenticada do Marco 6
    const examPayload = {
      schema_version: '1.0',
      exam: {
        title: `Simulado Avaliação ${testInfo.project.name}`,
        contest: 'INSS 2025',
        board: 'Cebraspe',
        taken_at: '2025-11-25',
        origin_type: 'OWN_SIMULATED',
        evaluation_mode: 'MULTIPLE_CHOICE',
        scoring_rule: {
          points_per_correct: 2,
          points_per_wrong: -0.5,
          points_per_blank: 0,
          void_policy: 'EXCLUDE_FROM_TOTAL',
          allow_negative_score: true,
        },
      },
      questions: [
        {
          question_number: 1,
          question_type: 'MULTIPLE_CHOICE',
          statement: 'Questão 1: Qual é a natureza do regime geral de previdência social?',
          options: [
            { key: 'A', text: 'Filiação obrigatória e caráter contributivo.' },
            { key: 'B', text: 'Filiação facultativa universal.' },
            { key: 'C', text: 'Capitalização individual exclusiva.' },
            { key: 'D', text: 'Assistência não contributiva.' },
          ],
          official_answer: { status: 'DEFINED', value: 'A' },
          classification: {
            subject: 'Direito Previdenciário',
            topic_path: ['Benefícios', 'Salário-família', 'Requisitos'],
          },
        },
        {
          question_number: 2,
          question_type: 'MULTIPLE_CHOICE',
          statement: 'Questão 2: Assinale a opção sobre segurados obrigatórios.',
          options: [
            { key: 'A', text: 'Opção incorreta A' },
            { key: 'B', text: 'Opção correta B' },
            { key: 'C', text: 'Opção incorreta C' },
          ],
          official_answer: { status: 'DEFINED', value: 'B' },
          classification: {
            subject: 'Direito Previdenciário',
            topic_path: ['Segurados'],
          },
        },
        {
          question_number: 3,
          question_type: 'MULTIPLE_CHOICE',
          statement: 'Questão 3: Questão que será explicitamente deixada em branco.',
          options: [
            { key: 'A', text: 'Alternativa A' },
            { key: 'B', text: 'Alternativa B' },
          ],
          official_answer: { status: 'DEFINED', value: 'A' },
          classification: { subject: null, topic_path: [] },
        },
        {
          question_number: 4,
          question_type: 'MULTIPLE_CHOICE',
          statement: 'Questão 4: Questão não informada (permanecerá pendente).',
          options: [
            { key: 'A', text: 'Alternativa A' },
            { key: 'B', text: 'Alternativa B' },
          ],
          official_answer: { status: 'DEFINED', value: 'B' },
          classification: { subject: null, topic_path: [] },
        },
      ],
    };

    const previewRes = await page.request.post('/api/imports/preview', {
      data: { rawJson: JSON.stringify(examPayload) },
    });
    const previewJson = (await previewRes.json()) as {
      ok: boolean;
      data: {
        preview: {
          previewBatchId: string;
          unknownCategories: Array<{ pathKey: string }>;
        };
      };
    };
    expect(previewJson.ok).toBe(true);

    const categoryResolutions: Record<string, { action: 'CREATE_CATEGORY' }> = {};
    for (const cat of previewJson.data.preview.unknownCategories) {
      categoryResolutions[cat.pathKey] = { action: 'CREATE_CATEGORY' };
    }

    const commitRes = await page.request.post('/api/imports/commit', {
      data: {
        previewBatchId: previewJson.data.preview.previewBatchId,
        categoryResolutions,
        allowWarnings: true,
        overrideDuplicateHash: false,
      },
    });
    expect(commitRes.ok()).toBe(true);

    // 3. Abrir /exams e entrar na prova importada
    await page.goto('/exams');
    await expect(page.getByText(`Simulado Avaliação ${testInfo.project.name}`)).toBeVisible();
    await page.getByRole('link', { name: /Registrar Respostas/i }).click();
    await expect(page.getByRole('heading', { name: /Simulado Avaliação/i })).toBeVisible();

    // 4. Registrar Q1 = A (correta -> +2,00 pts)
    await page
      .getByRole('button', { name: /Filiação obrigatória e caráter contributivo/i })
      .click();
    await expect(page.getByText('Respondida: A')).toBeVisible();
    await expect(page.getByText('Salvo no servidor')).toBeVisible();

    // 5. Ir para Q2, marcar B e depois alterar para A (incorreta -> -0,50 pts)
    await page.getByRole('button', { name: /Próxima/i }).click();
    await expect(page.getByText('Questão #2')).toBeVisible();
    await page.getByRole('button', { name: /Opção correta B/i }).click();
    await expect(page.getByText('Respondida: B')).toBeVisible();
    await page.getByRole('button', { name: /Opção incorreta A/i }).click();
    await expect(page.getByText('Respondida: A')).toBeVisible();

    // 6. Ir para Q3 e marcar explicitamente em branco (0,00 pts)
    await page.getByRole('button', { name: /Próxima/i }).click();
    await expect(page.getByText('Questão #3')).toBeVisible();
    await page.getByRole('button', { name: /Deixar em branco/i }).click();
    await expect(page.getByText('Deixada em branco')).toBeVisible();

    // Q4 permanece nao informada (MISSING -> PENDING)

    // 7. Concluir avaliacao e verificar resultados gerais (liquida = 2.00 - 0.50 = 1,50 / 6,00 pts, aprov = 1/3 = 33,33%, precisao = 1/2 = 50,00%)
    await page.getByRole('button', { name: /Concluir Avaliação/i }).click();
    await expect(
      page.getByText(/Avaliação concluída e snapshot reproduzível registrado/i),
    ).toBeVisible();
    await expect(page.getByText('1,50')).toBeVisible();
    await expect(page.getByText('33,33%')).toBeVisible();
    await expect(page.getByText('50,00%')).toBeVisible();
    await expect(page.getByText('1 Corretas')).toBeVisible();
    await expect(page.getByText('1 Incorretas')).toBeVisible();
    await expect(page.getByText('1 Em branco')).toBeVisible();
    await expect(page.getByText('1 Pendentes')).toBeVisible();

    // 8. Consultar desempenho por materia e assunto (hierarquico + sem classificacao)
    await page.getByRole('tab', { name: /Por Matéria e Assunto/i }).click();
    await expect(page.getByText('Direito Previdenciário')).toBeVisible();
    await expect(page.getByText('Requisitos')).toBeVisible();
    await expect(page.getByText('Sem Classificação Taxonômica')).toBeVisible();

    // 9. Reabrir a pagina (reload) e conferir que todos os dados permanecem persistidos
    await page.reload();
    await expect(page.getByText('Avaliada')).toBeVisible();
    await expect(page.getByText('1,50')).toBeVisible();
    await expect(page.getByText(/Motor de Avaliação v1\.0\.0/i)).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow).toBe(false);
    expect(consoleErrors).toEqual([]);
  });
});
