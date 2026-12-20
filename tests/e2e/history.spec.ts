import { expect, test } from '@playwright/test';

test.describe('Marco 9 — Historico, Comparacao e Evolucao E2E', () => {
  test('bloqueia acesso anonimo aos endpoints de historico e comparacao', async ({ request }) => {
    const resList = await request.get('/api/history');
    expect(resList.status()).toBe(401);
    expect(resList.headers()['x-robots-tag']).toBe('noindex, nofollow');

    const resComp = await request.get(
      '/api/history/compare?ids=11111111-1111-4111-8111-111111111111,22222222-2222-4222-8222-222222222222',
    );
    expect(resComp.status()).toBe(401);
    expect(resComp.headers()['x-robots-tag']).toBe('noindex, nofollow');
  });

  test('fluxo completo: estado vazio -> 2 provas heterogeneas -> filtros, evolucao, dificuldades recorrentes, detalhe individual, comparador lado a lado e gerenciamento seguro', async ({
    page,
  }, testInfo) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    const uniqueEmail = `hist-e2e-${testInfo.project.name}-${Date.now()}-${Math.floor(Math.random() * 10_000)}@example.com`;
    const password = 'SenhaHistorico#2026';

    // 1. Criar conta e verificar estado vazio em /history
    await page.goto('/register');
    await page.getByLabel('Nome').fill('Candidato Histórico');
    await page.getByLabel('E-mail').fill(uniqueEmail);
    await page.getByLabel('Senha', { exact: true }).fill(password);
    await page.getByLabel('Confirmar senha').fill(password);
    await page.getByRole('button', { name: /Criar conta gratuita/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);

    await page.goto('/history');
    await expect(page.getByText(/Seu histórico ainda está vazio/i)).toBeVisible();

    async function seedAndEvaluateExam(payload: Record<string, unknown>, conclude: boolean) {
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
      const examId = commitJson.data.result.examId;
      if (conclude) {
        await page.request.post(`/api/exams/${examId}/evaluate`);
      }
      return examId;
    }

    // 2. Importar e concluir 2 simulados com regras e conteudos distintos
    const exam1Id = await seedAndEvaluateExam(
      {
        schema_version: '1.0',
        exam: {
          title: `Simulado 01 Cebraspe ${testInfo.project.name}`,
          contest: 'INSS 2026',
          institution: 'INSS',
          board: 'Cebraspe',
          year: 2026,
          taken_at: '2026-01-10',
          origin_type: 'OWN_SIMULATED',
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
            statement: 'Questão 1 Salário-família',
            official_answer: { status: 'DEFINED', value: 'TRUE' },
            user_attempt: { answer_state: 'ANSWERED', selected_answer: 'FALSE' },
            classification: {
              subject: 'Direito Previdenciário',
              topic_path: ['Benefícios', 'Salário-família', 'Requisitos'],
            },
            comment: 'Comentário de revisão Q1',
          },
          {
            question_number: 2,
            question_type: 'TRUE_FALSE',
            statement: 'Questão 2 Salário-família',
            official_answer: { status: 'DEFINED', value: 'TRUE' },
            user_attempt: { answer_state: 'ANSWERED', selected_answer: 'FALSE' },
            classification: {
              subject: 'Direito Previdenciário',
              topic_path: ['Benefícios', 'Salário-família', 'Requisitos'],
            },
          },
        ],
      },
      true,
    );

    const exam2Id = await seedAndEvaluateExam(
      {
        schema_version: '1.0',
        exam: {
          title: `Simulado 02 FCC ${testInfo.project.name}`,
          contest: 'TRT 2026',
          institution: 'TRT',
          board: 'FCC',
          year: 2026,
          taken_at: '2026-02-15',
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
            statement: 'Questão 1 FCC Salário-família',
            options: [
              { key: 'A', text: 'A' },
              { key: 'B', text: 'B' },
            ],
            official_answer: { status: 'DEFINED', value: 'A' },
            user_attempt: { answer_state: 'ANSWERED', selected_answer: 'B' },
            classification: {
              subject: 'Direito Previdenciário',
              topic_path: ['Benefícios', 'Salário-família', 'Requisitos'],
            },
          },
          {
            question_number: 2,
            question_type: 'MULTIPLE_CHOICE',
            statement: 'Questão 2 FCC Salário-família',
            options: [
              { key: 'A', text: 'A' },
              { key: 'B', text: 'B' },
            ],
            official_answer: { status: 'DEFINED', value: 'A' },
            user_attempt: { answer_state: 'ANSWERED', selected_answer: 'A' },
            classification: {
              subject: 'Direito Previdenciário',
              topic_path: ['Benefícios', 'Salário-família', 'Requisitos'],
            },
          },
          {
            question_number: 3,
            question_type: 'MULTIPLE_CHOICE',
            statement: 'Questão 3 FCC Português',
            options: [
              { key: 'A', text: 'A' },
              { key: 'B', text: 'B' },
            ],
            official_answer: { status: 'DEFINED', value: 'A' },
            user_attempt: { answer_state: 'ANSWERED', selected_answer: 'A' },
            classification: {
              subject: 'Língua Portuguesa',
              topic_path: ['Sintaxe'],
            },
          },
        ],
      },
      true,
    );

    // 3. Acessar /history, filtrar, limpar filtros e inspecionar Evolucao e Dificuldades Recorrentes
    await page.goto('/history');
    await expect(page.getByText(`Simulado 01 Cebraspe ${testInfo.project.name}`)).toBeVisible();
    await expect(page.getByText(`Simulado 02 FCC ${testInfo.project.name}`)).toBeVisible();

    await page.getByLabel('Banca').selectOption('Cebraspe');
    await expect(page.getByText('1 ativo(s)')).toBeVisible();
    await expect(page.getByText(`Simulado 02 FCC ${testInfo.project.name}`)).toHaveCount(0);

    await page.getByRole('button', { name: /Limpar filtros/i }).click();
    await expect(page.getByText(`Simulado 02 FCC ${testInfo.project.name}`)).toBeVisible();

    // Aba Evolucao Percentual + alternancia de tabela
    await page.getByRole('tab', { name: /Evolução Percentual/i }).click();
    await expect(
      page.getByRole('heading', { name: 'Evolução Cronológica do Aproveitamento' }),
    ).toBeVisible();
    await page.getByRole('button', { name: /Ver tabela/i }).click();
    await expect(page.getByRole('table')).toBeVisible();

    // Aba Dificuldades Recorrentes
    await page.getByRole('tab', { name: /Dificuldades Recorrentes/i }).click();
    await expect(
      page.getByText('Direito Previdenciário > Benefícios > Salário-família > Requisitos'),
    ).toBeVisible();

    // 4. Detalhamento individual (/history/[examId]) — resposta vs gabarito separados e snapshot imutavel
    await page.goto(`/history/${exam1Id}`);
    await expect(page.getByRole('heading', { name: /Simulado 01 Cebraspe/i })).toBeVisible();
    await page.getByRole('tab', { name: /Questões e Gabarito/i }).click();
    await expect(page.getByText(/Sua resposta registrada:/i).first()).toBeVisible();
    await expect(page.getByText(/Gabarito oficial:/i).first()).toBeVisible();
    await expect(page.getByText(/Comentário de revisão Q1/i)).toBeVisible();

    await page.getByRole('tab', { name: /Integridade e Snapshots/i }).click();
    await expect(page.getByText(/Snapshot #1/i)).toBeVisible();

    // 5. Comparacao lado a lado (/history/compare) com guarda BR-009/BR-021 e arvore profunda
    await page.goto(`/history/compare?ids=${exam1Id},${exam2Id}`);
    await expect(page.getByText(/Escalas de pontuação bruta incompatíveis/i)).toBeVisible();
    await page.getByRole('button', { name: /Expandir assuntos/i }).click();
    await expect(page.getByText('Requisitos')).toBeVisible();

    const overflowCompare = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflowCompare).toBe(false);

    // 6. Gerenciamento seguro no historico: Limpar tentativa preserva a prova cadastrada
    await page.goto('/history');
    const overflowHistory = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflowHistory).toBe(false);

    await page
      .getByRole('button', { name: /Limpar tentativa/i })
      .first()
      .click();
    await page.getByRole('button', { name: /Confirmar limpeza da tentativa/i }).click();
    await expect(page.getByText(/Tentativa pessoal limpa com segurança/i)).toBeVisible();
    await expect(page.locator('span', { hasText: 'Avaliação em andamento' }).first()).toBeVisible();

    expect(consoleErrors).toEqual([]);
  });
});
