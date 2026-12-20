import { expect, test } from '@playwright/test';

test.describe('Marco 8 — Dashboard e Experiencia do Usuario E2E', () => {
  test('bloqueia acesso anonimo a /api/analytics/dashboard', async ({ request }) => {
    const res = await request.get('/api/analytics/dashboard');
    expect(res.status()).toBe(401);
    expect(res.headers()['x-robots-tag']).toBe('noindex, nofollow');
  });

  test('fluxo completo: estado vazio -> 2 provas heterogeneas -> KPIs, graficos, filtros, arvore profunda, nao classificadas e limpar filtros', async ({
    page,
  }, testInfo) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    const uniqueEmail = `dash-e2e-${testInfo.project.name}-${Date.now()}-${Math.floor(Math.random() * 10_000)}@example.com`;
    const password = 'SenhaDashboard#2026';

    // 1. Registrar usuario limpo e verificar estado vazio de onboarding no /dashboard
    await page.goto('/register');
    await page.getByLabel('Nome').fill('Candidato Dashboard');
    await page.getByLabel('E-mail').fill(uniqueEmail);
    await page.getByLabel('Senha', { exact: true }).fill(password);
    await page.getByLabel('Confirmar senha').fill(password);
    await page.getByRole('button', { name: /Criar conta gratuita/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByText(/Importar Primeira Prova \(JSON\)/i)).toBeVisible();

    // 2. Importar 2 provas com regras de pontuacao diferentes (Cebraspe +1/-1 e FCC +1/0) via API autenticada
    async function seedExam(payload: Record<string, unknown>) {
      const prevRes = await page.request.post('/api/imports/preview', {
        data: { rawJson: JSON.stringify(payload) },
      });
      const prevJson = (await prevRes.json()) as {
        data: {
          preview: {
            previewBatchId: string;
            unknownCategories: Array<{ pathKey: string }>;
          };
        };
      };
      const resolutions: Record<string, { action: 'CREATE_CATEGORY' }> = {};
      for (const cat of prevJson.data.preview.unknownCategories) {
        resolutions[cat.pathKey] = { action: 'CREATE_CATEGORY' };
      }
      const commitRes = await page.request.post('/api/imports/commit', {
        data: {
          previewBatchId: prevJson.data.preview.previewBatchId,
          categoryResolutions: resolutions,
          allowWarnings: true,
          overrideDuplicateHash: false,
        },
      });
      const commitJson = (await commitRes.json()) as { data: { result: { examId: string } } };
      return commitJson.data.result.examId;
    }

    const exam1Id = await seedExam({
      schema_version: '1.0',
      exam: {
        title: `INSS Cebraspe ${testInfo.project.name}`,
        contest: 'INSS 2025',
        board: 'Cebraspe',
        taken_at: '2025-11-10',
        origin_type: 'PAST_EXAM',
        evaluation_mode: 'TRUE_FALSE',
        scoring_rule: {
          points_per_correct: 1,
          points_per_wrong: -1,
          points_per_blank: 0,
          void_policy: 'EXCLUDE_FROM_TOTAL',
          allow_negative_score: true,
        },
      },
      questions: [
        {
          question_number: 1,
          question_type: 'TRUE_FALSE',
          statement: 'Questão profunda previdenciário',
          official_answer: { status: 'DEFINED', value: 'TRUE' },
          classification: {
            subject: 'Direito Previdenciário',
            topic_path: ['Benefícios', 'Benefícios em espécie', 'Salário-família', 'Requisitos'],
          },
        },
        {
          question_number: 2,
          question_type: 'TRUE_FALSE',
          statement: 'Questão sem classificação',
          official_answer: { status: 'DEFINED', value: 'FALSE' },
          classification: { subject: null, topic_path: [] },
        },
      ],
    });

    const d1Res = await page.request.get(`/api/exams/${exam1Id}`);
    const d1Json = (await d1Res.json()) as {
      data: { detail: { questions: Array<{ id: string }> } };
    };
    await page.request.patch(
      `/api/exams/${exam1Id}/questions/${d1Json.data.detail.questions[0]!.id}/answer`,
      {
        data: { answerState: 'ANSWERED', selectedAnswer: 'TRUE' },
      },
    );
    await page.request.patch(
      `/api/exams/${exam1Id}/questions/${d1Json.data.detail.questions[1]!.id}/answer`,
      {
        data: { answerState: 'ANSWERED', selectedAnswer: 'TRUE' },
      },
    );
    await page.request.post(`/api/exams/${exam1Id}/evaluate`);

    await seedExam({
      schema_version: '1.0',
      exam: {
        title: `TRT FCC ${testInfo.project.name}`,
        contest: 'TRT 2025',
        board: 'FCC',
        taken_at: '2025-11-20',
        origin_type: 'OWN_SIMULATED',
        evaluation_mode: 'MULTIPLE_CHOICE',
        scoring_rule: {
          points_per_correct: 1,
          points_per_wrong: 0,
          points_per_blank: 0,
          void_policy: 'EXCLUDE_FROM_TOTAL',
          allow_negative_score: true,
        },
      },
      questions: [
        {
          question_number: 1,
          question_type: 'MULTIPLE_CHOICE',
          statement: 'Questão administrativo',
          options: [
            { key: 'A', text: 'A' },
            { key: 'B', text: 'B' },
          ],
          official_answer: { status: 'DEFINED', value: 'A' },
          classification: {
            subject: 'Direito Administrativo',
            topic_path: ['Atos Administrativos'],
          },
        },
      ],
    });

    // 3. Recarregar /dashboard e validar KPIs, graficos, BR-009 ("Escalas distintas") e nao classificadas
    await page.goto('/dashboard');
    await expect(page.getByText('Escalas distintas')).toBeVisible();
    await expect(page.getByText('Distribuição de Resultados')).toBeVisible();
    await expect(page.getByText('Aproveitamento por Matéria')).toBeVisible();
    await expect(page.getByText('Questões Sem Classificação Taxonômica')).toBeVisible();

    // Alterna grafico de rosca para tabela acessivel e volta
    await page.getByRole('button', { name: /Ver tabela/i }).click();
    await expect(page.getByRole('table')).toBeVisible();
    await page.getByRole('button', { name: /Ver gráfico/i }).click();

    // 4. Filtrar por banca Cebraspe -> pontuacao consolidada fica comparavel (0,00 / 2,00 pts)
    await page.getByLabel('Banca').selectOption('Cebraspe');
    await expect(page.getByText('1 ativo(s)')).toBeVisible();
    await expect(page.getByText('/ 2,00 pts', { exact: true })).toBeVisible();

    // 5. Expandir materia e navegar ate o nivel 4 ("Requisitos")
    await page.getByRole('button', { name: /Expandir tudo/i }).click();
    await expect(page.getByText('Requisitos')).toBeVisible();

    // 6. Combinacao que zera resultados -> estado vazio filtrado -> Limpar filtros restaura tudo
    await page.getByLabel('Situação').selectOption('IN_PROGRESS');
    await expect(
      page.getByText(/Nenhum resultado encontrado para os filtros aplicados/i),
    ).toBeVisible();
    await page
      .getByRole('button', { name: /Limpar filtros/i })
      .first()
      .click();
    await expect(page.getByText('Escalas distintas')).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow).toBe(false);
    expect(consoleErrors).toEqual([]);
  });
});
