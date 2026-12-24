import { expect, test } from '@playwright/test';

test.describe('Fase 4.1 — Seletor de Banca e Prévia A–E em /provas/nova', () => {
  test('seleciona FGV, atualiza regra sugerida para +1/0/0 e valida prévia de texto A–E', async ({
    page,
  }, testInfo) => {
    const email = `mc-e2e-${testInfo.project.name}-${Date.now()}-${Math.floor(Math.random() * 10_000)}@example.com`;
    const password = 'SenhaMc#2026';

    await page.goto('/register');
    await page.getByLabel('Nome').fill('Candidato FGV');
    await page.getByLabel('E-mail').fill(email);
    await page.getByLabel('Senha', { exact: true }).fill(password);
    await page.getByLabel('Confirmar senha').fill(password);
    await page.getByRole('button', { name: /Criar conta gratuita/i }).click();
    await expect(page).toHaveURL(/\/(dashboard|provas)/, { timeout: 15_000 });

    await page.goto('/provas/nova');

    // Padrao Cebraspe (+1 / -1 / 0)
    await expect(page.getByText('+1 / -1 / 0')).toBeVisible();

    // Seleciona FGV -> regra sugerida muda para +1 / 0 / 0
    await page.getByLabel(/Banca \(opcional\)/i).selectOption('FGV');
    await expect(page.getByText('+1 / 0 / 0')).toBeVisible();

    // Entrada por texto aceita A-E (B conta como resposta, nao branco)
    await page.getByRole('button', { name: /Entrada por texto/i }).click();
    await page.getByPlaceholder(/ABECD-A/i).fill('ABEC-');
    await expect(page.getByText(/Reconhecidas:\s*4/i)).toBeVisible();
    await expect(page.getByText(/Em branco:\s*1/i)).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow).toBe(false);
  });
});
