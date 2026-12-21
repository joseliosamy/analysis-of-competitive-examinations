import { expect, test } from '@playwright/test';

const FORBIDDEN_UI_TERMS = [
  'BR-003',
  'BR-005',
  'BR-009',
  'BR-020',
  'BR-021',
  'Motor de Avaliação (v1.0.0)',
  'Contrato v1.0',
  '9 camadas',
  'OBJECTIVE',
  'STAGE_SCORE',
  'Ainda não pesquisado',
  'Editar metadados',
  'Reavaliar Prova',
];

test.describe('Reestruturação UX — Concurso Analytics (Desktop, Tablet e Mobile)', () => {
  test('valida fluxo completo, navbar simplificada, redirecionamentos e responsividade sem overflow', async ({
    page,
  }, testInfo) => {
    const consoleErrors: string[] = [];
    const failedResponses: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('response', (res) => {
      if (res.status() >= 500) {
        failedResponses.push(`${res.status()} ${res.url()}`);
      }
    });

    // 1. Desktop 1440x900 — Home
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.getByText('Concurso Analytics').first()).toBeVisible();
    const homeOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    );
    expect(homeOverflow).toBe(true);

    // 2. Cadastro e redirecionamento para /provas
    const uniqueEmail = `qa.ux.${testInfo.project.name}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}@exemplo.com`;
    await page.goto('/register');
    await page.getByLabel('Nome').fill('Candidato QA');
    await page.getByLabel('E-mail').fill(uniqueEmail);
    await page.getByLabel('Senha', { exact: true }).fill('SenhaForte123!');
    await page.getByLabel('Confirmar senha').fill('SenhaForte123!');
    await page.getByRole('button', { name: /criar conta/i }).click();

    await expect(page).toHaveURL(/\/provas$/, { timeout: 15_000 });
    await expect(page.getByRole('heading', { name: 'Minhas Provas', exact: true })).toBeVisible();

    // Verifica Navbar enxuta (3 itens + CTA + dropdown)
    const nav = page.getByRole('navigation', { name: 'Navegação principal' });
    await expect(nav.getByRole('link', { name: 'Minhas Provas' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Desempenho' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Notas de Corte' })).toBeVisible();
    await expect(page.getByRole('link', { name: /Adicionar Prova/i }).first()).toBeVisible();

    // 3. Adicionar Prova (/provas/nova)
    await page.goto('/provas/nova');
    await expect(page.getByRole('heading', { name: 'Adicionar Prova' })).toBeVisible();
    await expect(page.getByText('1. Dados e Materiais')).toBeVisible();
    await expect(page.getByText('2. Conferência')).toBeVisible();
    await expect(page.getByText('3. Resultado')).toBeVisible();
    await expect(page.getByText('1. Prova limpa')).toBeVisible();
    await expect(page.getByText('2. Gabarito oficial')).toBeVisible();
    await expect(page.getByText('3. Suas respostas')).toBeVisible();

    const bodyNova = await page.locator('body').innerText();
    for (const term of FORBIDDEN_UI_TERMS) {
      expect(bodyNova).not.toContain(term);
    }

    // 4. Desempenho (/desempenho) e redirect legado (/dashboard -> /desempenho)
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/desempenho$/);
    await expect(page.getByRole('heading', { name: 'Desempenho', exact: true })).toBeVisible();
    const bodyDesempenho = await page.locator('body').innerText();
    for (const term of FORBIDDEN_UI_TERMS) {
      expect(bodyDesempenho).not.toContain(term);
    }

    // 5. Notas de Corte (/notas-de-corte) e redirect legado (/simulator -> /notas-de-corte)
    await page.goto('/simulator');
    await expect(page).toHaveURL(/\/notas-de-corte$/);
    await expect(page.getByRole('heading', { name: 'Notas de Corte' })).toBeVisible();
    const bodyNotas = await page.locator('body').innerText();
    expect(bodyNotas).not.toContain('Base Histórica');
    for (const term of FORBIDDEN_UI_TERMS) {
      expect(bodyNotas).not.toContain(term);
    }

    // 6. Tablet 768x1024
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto('/provas');
    const tabletOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    );
    expect(tabletOverflow).toBe(true);

    // 7. Mobile 390x844
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/provas');
    const mobileOverflowProvas = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    );
    expect(mobileOverflowProvas).toBe(true);

    await page.getByRole('button', { name: 'Abrir menu' }).click();
    await expect(
      page.getByRole('navigation', { name: 'Navegação móvel' }).getByRole('link', {
        name: 'Desempenho',
      }),
    ).toBeVisible();

    await page.goto('/provas/nova');
    const mobileOverflowNova = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    );
    expect(mobileOverflowNova).toBe(true);

    expect(consoleErrors).toEqual([]);
    expect(failedResponses).toEqual([]);
  });
});
