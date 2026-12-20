import { expect, test } from '@playwright/test';

test.describe('Marco 5 — Taxonomia Hierarquica E2E', () => {
  test('bloqueia acesso anonimo a /taxonomy e /api/taxonomy/tree', async ({ page, request }) => {
    await page.goto('/taxonomy');
    await expect(page).toHaveURL(/\/login/);

    const apiRes = await request.get('/api/taxonomy/tree');
    expect(apiRes.status()).toBe(401);
    expect(apiRes.headers()['x-robots-tag']).toBe('noindex, nofollow');
  });

  test('fluxo completo na UI: arvore com 5 niveis, duplicidade, busca, movimentacao, desativacao e exclusao protegida', async ({
    page,
  }, testInfo) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });

    const uniqueEmail = `tax-e2e-${testInfo.project.name}-${Date.now()}-${Math.floor(Math.random() * 10_000)}@example.com`;
    const password = 'SenhaTaxonomia#2026';

    // 1. Autenticar criando conta limpa
    await page.goto('/register');
    await page.getByLabel('Nome').fill('Estudante Taxonomia');
    await page.getByLabel('E-mail').fill(uniqueEmail);
    await page.getByLabel('Senha', { exact: true }).fill(password);
    await page.getByLabel('Confirmar senha').fill(password);
    await page.getByRole('button', { name: /Criar conta gratuita/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);

    // 2. Navegar para /taxonomy
    await page.goto('/taxonomy');
    await expect(page.getByRole('heading', { name: /Taxonomia de Conhecimentos/i })).toBeVisible();

    // 3. Criar materia raiz "Direito Previdenciário"
    await page.getByRole('button', { name: /Nova Matéria/i }).click();
    await page.getByLabel('Nome').fill('Direito Previdenciário');
    await page.getByLabel(/Descrição/i).fill('Matéria central do concurso INSS');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByText(/Matéria criada com sucesso/i)).toBeVisible();

    // 4. Criar cadeia profunda de 4 niveis abaixo da materia (total 5 niveis: N0 -> N4)
    const chain = ['Benefícios', 'Benefícios em espécie', 'Salário-família', 'Requisitos'];
    for (const label of chain) {
      await page.getByRole('button', { name: /Novo (Assunto|Subassunto)/i }).click();
      await page.getByLabel('Nome').fill(label);
      await page.getByRole('button', { name: 'Salvar' }).click();
      await expect(page.getByRole('heading', { level: 3, name: label })).toBeVisible();
    }

    // Confirma breadcrumb completo de 5 niveis e badge Nivel 4
    const breadcrumbNav = page.getByRole('navigation', { name: /Caminho hierárquico/i });
    await expect(breadcrumbNav).toContainText('Direito Previdenciário');
    await expect(breadcrumbNav).toContainText('Salário-família');
    await expect(breadcrumbNav).toContainText('Requisitos');
    await expect(page.getByText('Nível 4')).toBeVisible();

    // 5. Testar deteccao de duplicidade (sem acento/maiuscula) no nivel pai "Salário-família"
    await breadcrumbNav.getByRole('button', { name: 'Salário-família' }).click();
    await page.getByRole('button', { name: /Novo Subassunto/i }).click();
    await page.getByLabel('Nome').fill('  REQUISITOS  ');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await expect(
      page.getByRole('alert').filter({ hasText: /Ja existe uma categoria equivalente/i }),
    ).toBeVisible();
    await page.getByRole('button', { name: /Selecionar ["“]Requisitos["”] existente/i }).click();

    // 6. Criar ramo "Custeio" na raiz da materia e mover "Salário-família" (com seu filho "Requisitos") para dentro de "Custeio"
    await breadcrumbNav.getByRole('button', { name: 'Direito Previdenciário' }).click();
    await page.getByRole('button', { name: /Novo Assunto/i }).click();
    await page.getByLabel('Nome').fill('Custeio');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByText(/Assunto adicionado à árvore/i)).toBeVisible();

    // 7. Buscar "salario" (sem acento) e navegar direto para "Salário-família"
    const searchInput = page.getByLabel(/Pesquisar matéria ou assunto/i);
    await searchInput.fill('salario');
    await expect(
      page.getByRole('button', { name: /Salário-família.*Direito Previdenciário/i }),
    ).toBeVisible();
    await page.getByRole('button', { name: /Salário-família.*Direito Previdenciário/i }).click();

    // 8. Mover "Salário-família" para dentro de "Custeio"
    await page.getByRole('button', { name: /^Mover$/i }).click();
    const targetParentSelect = page.getByLabel(/Categoria pai de destino/i);
    const custeioOption = targetParentSelect.locator('option', { hasText: 'Custeio' });
    const custeioVal = await custeioOption.getAttribute('value');
    expect(custeioVal).toBeTruthy();
    await targetParentSelect.selectOption(custeioVal!);
    await page.getByRole('button', { name: /Confirmar movimentação/i }).click();
    await expect(page.getByText(/Categoria movida preservando identificador/i)).toBeVisible();
    await expect(breadcrumbNav).toContainText('Custeio');

    // 9. Tentar excluir "Salário-família" (tem filho "Requisitos") -> exclusao bloqueada e oferece desativar
    await page.getByRole('button', { name: /^Excluir$/i }).click();
    await expect(page.getByText(/Exclusão bloqueada/i)).toBeVisible();
    await page.getByRole('button', { name: /Desativar em vez de excluir/i }).click();
    await expect(page.getByText(/Categoria desativada com histórico preservado/i)).toBeVisible();

    // Reativar novamente
    await page.getByRole('button', { name: /Reativar/i }).click();
    await expect(page.getByText(/Categoria reativada com sucesso/i)).toBeVisible();

    // Verifica zero overflow horizontal em todos os viewports
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow).toBe(false);

    // Filtra apenas o esperado 409 do teste intencional de duplicidade
    const unexpectedErrors = consoleErrors.filter((text) => !text.includes('status of 409'));
    expect(unexpectedErrors).toEqual([]);
  });
});
