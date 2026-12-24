import { expect, test } from '@playwright/test';

test.describe('Fase 3 — /provas/nova (Fluxo Automático, 3 Modos e Regressão JSON Manual)', () => {
  test('exibe as 2 abas, 3 modos de resposta, prévia em texto e preserva importação JSON manual', async ({
    page,
  }, testInfo) => {
    const uniqueEmail = `phase3-e2e-${testInfo.project.name}-${Date.now()}-${Math.floor(Math.random() * 10_000)}@example.com`;
    const password = 'SenhaPhase3#2026';

    await page.goto('/register');
    await page.getByLabel('Nome').fill('Candidato Fase 3');
    await page.getByLabel('E-mail').fill(uniqueEmail);
    await page.getByLabel('Senha', { exact: true }).fill(password);
    await page.getByLabel('Confirmar senha').fill(password);
    await page.getByRole('button', { name: /Criar conta gratuita/i }).click();
    await expect(page).toHaveURL(/\/(dashboard|provas)/, { timeout: 15_000 });

    await page.goto('/provas/nova');
    await expect(
      page.getByRole('tab', { name: /Processar arquivos da prova \(Automático\)/i }),
    ).toBeVisible();
    await expect(
      page.getByRole('tab', { name: /Importar JSON manualmente/i }),
    ).toBeVisible();

    // Verifica os 3 modos de entrada de respostas
    await expect(page.getByRole('button', { name: /Foto \/ PDF da folha/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Entrada por texto/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Grade manual rápida/i })).toBeVisible();

    // Testa previa instantanea em texto
    await page.getByRole('button', { name: /Entrada por texto/i }).click();
    await page.getByPlaceholder(/CEECC-EC/i).fill('CEEC-');
    await expect(page.getByText(/Reconhecidas:/i)).toBeVisible();
    await expect(page.getByText(/Em branco:/i)).toBeVisible();

    // Sem overflow horizontal
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow).toBe(false);

    // Captura evidencia visual no tema claro
    await page.screenshot({
      path: `test-results/phase3-provas-nova-${testInfo.project.name}-light.png`,
      fullPage: true,
    });

    // Verifica regressao: aba manual JSON continua intacta
    await page.getByRole('tab', { name: /Importar JSON manualmente/i }).click();
    await expect(
      page.getByRole('button', { name: /Copiar modelo para ChatGPT \/ Gemini/i }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Selecionar arquivo', exact: true }),
    ).toBeVisible();
  });
});
