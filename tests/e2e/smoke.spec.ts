import { expect, test } from '@playwright/test';

test.describe('Fundacao Tecnica — Smoke Tests', () => {
  test('pagina inicial renderiza sem erros de console e sem overflow horizontal', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error') {
        consoleErrors.push(message.text());
      }
    });

    const response = await page.goto('/');
    expect(response?.status()).toBe(200);

    await expect(
      page.getByRole('heading', {
        name: /Diagnóstico analítico para provas e simulados de concursos públicos/i,
      }),
    ).toBeVisible();

    await expect(page.getByRole('link', { name: /Criar conta gratuita/i })).toBeVisible();
    await expect(page.getByRole('link', { name: /Já tenho conta/i })).toBeVisible();

    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(hasHorizontalOverflow).toBe(false);
    expect(consoleErrors).toEqual([]);
  });

  test('endpoint /api/health responde 200 com cabecalhos de seguranca e noindex', async ({
    request,
  }) => {
    const response = await request.get('/api/health');
    expect(response.status()).toBe(200);
    expect(response.headers()['x-robots-tag']).toBe('noindex, nofollow');
    expect(response.headers()['x-content-type-options']).toBe('nosniff');

    const payload = (await response.json()) as { status: string; checks: { app: string } };
    expect(payload.status).toBe('ok');
    expect(payload.checks.app).toBe('ok');
  });
});
