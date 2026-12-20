import { expect, test } from '@playwright/test';

test.describe('Marco 9.1 — Base Historica e Simulador de Nota de Corte E2E', () => {
  test('bloqueia acesso anonimo aos endpoints do simulador', async ({ request }) => {
    const res = await request.get('/api/simulator/catalog');
    expect(res.status()).toBe(401);
    expect(res.headers()['x-robots-tag']).toBe('noindex, nofollow');

    const resSim = await request.post('/api/simulator/simulate', {
      data: { manualScore: 80, manualMaxScore: 120 },
    });
    expect(resSim.status()).toBe(401);
  });

  test('fluxo completo: importar JSON historico (com previa), simular nota, verificar niveis 1/2/3 e responsividade', async ({
    page,
  }, testInfo) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    const uniqueEmail = `sim-e2e-${testInfo.project.name}-${Date.now()}-${Math.floor(Math.random() * 10_000)}@example.com`;
    const password = 'SenhaSimulador#2026';

    await page.goto('/register');
    await page.getByLabel('Nome').fill('Candidato Simulador');
    await page.getByLabel('E-mail').fill(uniqueEmail);
    await page.getByLabel('Senha', { exact: true }).fill(password);
    await page.getByLabel('Confirmar senha').fill(password);
    await page.getByRole('button', { name: /Criar conta gratuita/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);

    await page.goto('/simulator');
    await expect(page.getByRole('heading', { name: 'Simulador de Nota de Corte' })).toBeVisible();

    // Ir para aba Base Historica e importar JSON valido
    await page.getByRole('tab', { name: /Base Histórica/i }).click();
    const sampleJson = JSON.stringify({
      historical_contest_data_schema_version: '1.0',
      researched_at: '2026-12-20',
      contest: {
        name: `INSS Referência ${testInfo.project.name}`,
        institution: 'Instituto Nacional do Seguro Social',
        institution_acronym: 'INSS',
        administrative_sphere: 'FEDERAL',
        board: 'Cebraspe',
        exam_year: 2022,
        status: 'HOMOLOGATED',
        validity_months: 12,
      },
      sources: [
        {
          key: 's1',
          source_category: 'OFFICIAL_DEFINITIVE',
          title: 'Resultado Definitivo Oficial',
          url: 'https://www.cebraspe.org.br/concursos/inss_22',
        },
      ],
      roles: [{ key: 'tss', name: 'Técnico do Seguro Social' }],
      localities: [
        {
          key: 'sp',
          scope_level: 'ASSIGNMENT_LOCALITY',
          name: 'GEX São Paulo',
          state_code: 'SP',
          application_cities_note: 'São Paulo/SP',
        },
      ],
      modalities: [
        {
          key: 'ac',
          code: 'AC',
          name: 'Ampla Concorrência',
          is_default_wide_competition: true,
        },
      ],
      vacancies: [
        {
          role_key: 'tss',
          locality_key: 'sp',
          modality_key: 'ac',
          immediate_vacancies: 10,
          reserve_list_limit: 20,
          source_key: 's1',
        },
      ],
      cutoff_observations: [
        {
          role_key: 'tss',
          locality_key: 'sp',
          modality_key: 'ac',
          observation_type: 'IMMEDIATE_VACANCIES_CUTOFF',
          score_scope: 'OBJECTIVE',
          score_value: 84,
          max_score: 120,
          rank_position: 10,
          verification_status: 'OFFICIAL_VERIFIED',
          source_key: 's1',
        },
      ],
      summons_events: [
        {
          role_key: 'tss',
          locality_key: 'sp',
          modality_key: 'ac',
          event_type: 'SUMMONS',
          event_date: '2023-07-01',
          label: '1ª Convocação',
          reached_rank_position: 15,
          summoned_count: 5,
          verification_status: 'OFFICIAL_VERIFIED',
          source_key: 's1',
        },
      ],
      score_distributions: [
        {
          role_key: 'tss',
          locality_key: 'sp',
          modality_key: 'ac',
          score_scope: 'OBJECTIVE',
          max_score: 120,
          rank_position: 1,
          score_value: 98,
        },
        {
          role_key: 'tss',
          locality_key: 'sp',
          modality_key: 'ac',
          score_scope: 'OBJECTIVE',
          max_score: 120,
          rank_position: 10,
          score_value: 84,
        },
        {
          role_key: 'tss',
          locality_key: 'sp',
          modality_key: 'ac',
          score_scope: 'OBJECTIVE',
          max_score: 120,
          rank_position: 18,
          score_value: 76,
        },
      ],
    });

    await page.getByLabel(/Cole o JSON gerado/i).fill(sampleJson);
    await page.getByRole('button', { name: /Validar e Pré-visualizar/i }).click();
    await expect(page.getByText('Pronto para confirmar')).toBeVisible();
    await page.getByRole('button', { name: /Confirmar Importação Histórica/i }).click();
    await expect(page.getByText(/Base atualizada:/i)).toBeVisible();

    // Voltar para aba Simulador e executar simulacao manual
    await page.getByRole('tab', { name: /^Simulador$/i }).click();
    await page.getByLabel(/Pontuação obtida/i).fill('80');
    await page.getByRole('button', { name: /Executar Simulação Histórica/i }).click();

    await expect(page.getByText(/Nível 1 — Comparação com Notas Históricas/i)).toBeVisible();
    await expect(page.getByText(/Nível 2 — Estimativa de Classificação/i)).toBeVisible();
    await expect(page.getByText(/Nível 3 — Cenários Históricos de Convocação/i)).toBeVisible();
    await expect(page.getByText(/1ª Convocação/i)).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow).toBe(false);
    expect(consoleErrors).toEqual([]);
  });
});
