import { expect, test } from '@playwright/test';

test.describe('Autenticacao, Rotas Protegidas e Responsividade', () => {
  test('bloqueia acesso anonimo a /dashboard, /settings e /api/me', async ({ page, request }) => {
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login/);

    await page.goto('/settings');
    await expect(page).toHaveURL(/\/login/);

    const meResponse = await request.get('/api/me');
    expect(meResponse.status()).toBe(401);
    expect(meResponse.headers()['x-robots-tag']).toBe('noindex, nofollow');
  });

  test('fluxo completo: cadastro -> area privada -> atualizar perfil -> logout -> login novamente', async ({
    page,
  }, testInfo) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });

    const uniqueEmail = `e2e-${testInfo.project.name}-${Date.now()}-${Math.floor(Math.random() * 10_000)}@example.com`;
    const password = 'SenhaValida#2026';

    // 1. Cadastro
    await page.goto('/register');
    await page.getByLabel('Nome').fill('Candidato E2E');
    await page.getByLabel('E-mail').fill(uniqueEmail);
    await page.getByLabel('Senha', { exact: true }).fill(password);
    await page.getByLabel('Confirmar senha').fill(password);
    await page.getByRole('button', { name: /Criar conta gratuita/i }).click();

    // 2. Redirecionamento para area autenticada protegida
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByRole('heading', { name: /Olá, Candidato E2E/i })).toBeVisible();

    const overflowDash = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflowDash).toBe(false);

    // 3. Atualizacao de perfil em /settings
    await page.goto('/settings');
    await expect(page.getByRole('heading', { name: /Configurações da Conta/i })).toBeVisible();
    await page.getByLabel('Nome de exibição').fill('Candidato Atualizado');
    await page.getByRole('button', { name: /Salvar alterações/i }).click();
    await expect(page.getByText(/Nome atualizado com sucesso/i)).toBeVisible();

    // 4. Logout e confirmacao de protecao da rota privada
    await page.getByRole('button', { name: /Sair/i }).click();
    await expect(page).toHaveURL(/\/login/);

    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login/);

    // 5. Login invalido mostra erro generico
    await page.getByLabel('E-mail').fill(uniqueEmail);
    await page.getByLabel('Senha').fill('SenhaIncorreta#000');
    await page.getByRole('button', { name: /Entrar na plataforma/i }).click();
    await expect(
      page.getByRole('alert').filter({ hasText: /E-mail ou senha invalidos/i }),
    ).toBeVisible();

    // 6. Login valido restaura acesso com nome atualizado
    await page.getByLabel('Senha').fill(password);
    await page.getByRole('button', { name: /Entrar na plataforma/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByRole('heading', { name: /Olá, Candidato Atualizado/i })).toBeVisible();

    const unexpectedConsoleErrors = consoleErrors.filter((text) => !text.includes('status of 401'));
    expect(unexpectedConsoleErrors).toEqual([]);
  });
});
