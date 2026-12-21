import { expect, test } from '@playwright/test';

const ROUTES = ['/provas', '/provas/nova', '/desempenho', '/notas-de-corte'];

test.describe('Prism Design System — Inspeção Visual nas 4 Matrizes', () => {
  test('valida Desktop Light, Desktop Dark, Mobile Light e Mobile Dark com sidebar colapsável e zero overflow', async ({
    page,
  }, testInfo) => {
    test.setTimeout(90_000);
    const consoleErrors: string[] = [];
    const serverErrors: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('response', (res) => {
      if (res.status() >= 500) serverErrors.push(`${res.status()} ${res.url()}`);
    });

    // Cadastro de usuario de teste
    const uniqueEmail = `qa.prism.${testInfo.project.name}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}@exemplo.com`;
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/register');
    await page.getByLabel('Nome').fill('Candidato Prism');
    await page.getByLabel('E-mail').fill(uniqueEmail);
    await page.getByLabel('Senha', { exact: true }).fill('SenhaForte123!');
    await page.getByLabel('Confirmar senha').fill('SenhaForte123!');
    await page.getByRole('button', { name: /criar conta/i }).click();
    await expect(page).toHaveURL(/\/provas$/, { timeout: 15_000 });

    // 1. Desktop Light Mode (1440x900) + colapso da sidebar
    await page.evaluate(() => {
      localStorage.setItem('concurso-analytics-theme', 'light');
      document.documentElement.classList.remove('dark');
    });
    for (const route of ROUTES) {
      await page.goto(route);
      const noOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      );
      expect(noOverflow, `Overflow em Desktop Light na rota ${route}`).toBe(true);
    }

    // Testa colapso e expansao da sidebar
    await page.goto('/provas');
    await page.getByRole('button', { name: 'Recolher barra lateral' }).click();
    await expect(page.getByRole('button', { name: 'Expandir barra lateral' })).toBeVisible();
    await page.getByRole('button', { name: 'Expandir barra lateral' }).click();
    await expect(page.getByRole('button', { name: 'Recolher barra lateral' })).toBeVisible();

    // 2. Desktop Dark Mode (1440x900)
    await page.getByRole('button', { name: 'Alternar para tema escuro' }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    for (const route of ROUTES) {
      await page.goto(route);
      await expect(page.locator('html')).toHaveClass(/dark/);
      const noOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      );
      expect(noOverflow, `Overflow em Desktop Dark na rota ${route}`).toBe(true);
    }

    // 3. Mobile Dark Mode (390x844)
    await page.setViewportSize({ width: 390, height: 844 });
    for (const route of ROUTES) {
      await page.goto(route);
      await expect(page.locator('html')).toHaveClass(/dark/);
      const noOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      );
      expect(noOverflow, `Overflow em Mobile Dark na rota ${route}`).toBe(true);
    }

    // 4. Mobile Light Mode (390x844) + drawer mobile
    await page.getByRole('button', { name: 'Alternar para tema claro' }).click();
    await expect(page.locator('html')).not.toHaveClass(/dark/);
    for (const route of ROUTES) {
      await page.goto(route);
      const noOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      );
      expect(noOverflow, `Overflow em Mobile Light na rota ${route}`).toBe(true);
    }

    await page.getByRole('button', { name: 'Abrir menu' }).click();
    await expect(
      page.getByRole('navigation', { name: 'Navegação móvel' }).getByRole('link', {
        name: 'Notas de Corte',
      }),
    ).toBeVisible();

    expect(consoleErrors).toEqual([]);
    expect(serverErrors).toEqual([]);
  });
});
