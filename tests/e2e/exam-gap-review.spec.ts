import { expect, test } from '@playwright/test';
import { PENDING_EXAM_STATEMENT } from '../../src/modules/processing/exam-gap-review';

test('abre os campos da questão pendente e permite salvar a conferência', async ({
  page,
}, info) => {
  await page.goto('/register');
  await page.getByLabel('Nome').fill('Conferência de prova');
  await page.getByLabel('E-mail').fill(`gap-${info.project.name}-${Date.now()}@example.com`);
  await page.getByLabel('Senha', { exact: true }).fill('TesteLocal#2027');
  await page.getByLabel('Confirmar senha').fill('TesteLocal#2027');
  await page.getByRole('button', { name: /Criar conta gratuita/i }).click();
  await expect(page).toHaveURL(/\/(dashboard|provas)/, { timeout: 25_000 });

  const id = '03000000-0000-4000-8000-000000000001';
  const now = new Date().toISOString();
  const doubt = {
    id: 'missing-exam-1',
    questionNumber: 1,
    kind: 'MISSING_QUESTION_NUMBER',
    reason: 'A extração não encontrou o texto desta questão.',
    validOptions: ['A', 'B', 'C', 'D'],
    resolved: false,
    requiresHumanReview: true,
    affectsScore: true,
  };
  const question = {
    n: 1,
    t: 'SINGLE_CHOICE',
    s: PENDING_EXAM_STATEMENT,
    a: ['A', 'B', 'C', 'D'].map((key) => [key, null]),
    m: [],
    c: [],
    p: [4],
    u: { status: 'ANSWERED', value: 'B' },
    g: { status: 'FINAL', value: 'B' },
  };
  const job = {
    id,
    status: 'READY_FOR_REVIEW',
    answerInputMode: 'MANUAL',
    progressJson: { stage: 'READY_FOR_REVIEW', completedSteps: [], doubtItems: [doubt] },
    storageKeysJson: {},
    draftPayloadJson: {
      schema_version: '2.0',
      exam: { title: 'Prova de teste', evaluation_mode: 'SINGLE_CHOICE' },
      booklets: [{ id: 'B1', code: 'DEFAULT', expected_questions: 1 }],
      materials: [],
      taxonomies: [],
      documents: [],
      questions: [question],
    },
    omrCropsJson: [],
    warningsJson: [],
    createdAt: now,
    updatedAt: now,
  };

  const browserErrors: string[] = [];
  page.on('pageerror', (error) => browserErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') browserErrors.push(message.text());
  });
  page.on('response', (response) => {
    if (response.status() >= 400) browserErrors.push(`${response.status()} ${response.url()}`);
  });
  await page.route(new RegExp(`/api/processing-jobs/${id}(?:\\?.*|/draft)?$`), async (route) => {
    if (route.request().method() === 'PATCH') {
      const body = route.request().postDataJSON();
      expect(body.questions[0]).toMatchObject({ n: 1, u: question.u, g: question.g });
      expect(body.questions[0].s).toBe('Enunciado conferido no caderno.');
      expect(body.questions[0].a).toEqual(
        ['A', 'B', 'C', 'D'].map((key) => [key, `Alternativa conferida ${key}`]),
      );
      await route.fulfill({
        json: {
          ok: true,
          data: {
            job: {
              ...job,
              draftPayloadJson: { ...job.draftPayloadJson, questions: body.questions },
              progressJson: { ...job.progressJson, doubtItems: [] },
            },
          },
        },
      });
      return;
    }
    await route.fulfill({ json: { ok: true, data: { job, hasDraft: true } } });
  });

  await page.goto(`/provas/nova?job=${id}`);
  await page.getByRole('button', { name: 'Preencher questão' }).click();
  const statement = page.getByRole('textbox', { name: 'Enunciado da questão 1' });
  await expect(statement).toBeVisible();
  await expect(statement).toHaveValue('');
  await statement.fill('Enunciado conferido no caderno.');
  for (const key of 'ABCD') {
    await page
      .getByRole('textbox', { name: `Questão 1 alternativa ${key}` })
      .fill(`Alternativa conferida ${key}`);
  }
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    .toBe(true);
  await page.screenshot({ path: info.outputPath('conferencia-questao.png') });
  await page.getByRole('button', { name: 'Salvar alterações' }).click();
  await expect(page.getByText('Alterações salvas com sucesso.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Preencher questão' })).toHaveCount(0);
  expect(browserErrors).toEqual([]);
});
