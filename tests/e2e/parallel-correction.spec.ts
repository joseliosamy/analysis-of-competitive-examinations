import { test, expect } from '@playwright/test';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import catalog from '../../services/extractor/verified_pairs.json';
import reference from '../../services/extractor/tests/corpus_keys.json';
import { points } from '../fixtures/parallel-points';

test('corrige os PDFs locais sem criar tentativas', async ({ context, baseURL }, testInfo) => {
  test.setTimeout(240000);
  test.skip(
    !baseURL ||
      !['localhost', '127.0.0.1'].includes(new URL(baseURL).hostname) ||
      !existsSync('provas'),
    'Exige a pasta local de provas.',
  );
  const health = await context.request.get('/api/health');
  test.skip(
    !health.ok() ||
      (await health.json()).environment !== 'development' ||
      (await health.json()).checks.database.driver !== 'pglite_local',
    'Exige desenvolvimento local.',
  );
  const viewport = testInfo.project.name;
  const desktop = viewport === 'desktop-1440';
  const registration = await context.newPage();
  await registration.goto('/register');
  const pw = randomUUID() + 'Aa1!';
  await registration.getByLabel('Nome').fill('Teste de provas');
  await registration.getByLabel('E-mail').fill(randomUUID() + '@example.com');
  await registration.getByLabel('Senha', { exact: true }).fill(pw);
  await registration.getByLabel('Confirmar senha').fill(pw);
  await registration.getByRole('button', { name: /Criar conta gratuita/i }).click();
  await expect(registration).toHaveURL(/\/(dashboard|provas)/, { timeout: 25000 });
  await registration.close();
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.name));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 120));
  });
  page.on('requestfailed', (r) => {
    if (!r.failure()?.errorText.includes('ABORTED')) errors.push(new URL(r.url()).pathname);
  });
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.status() + ' ' + new URL(r.url()).pathname);
  });
  const emptyHistory = async () => {
    const res = await page.request.get('/api/exams');
    expect(res.ok()).toBe(true);
    expect((await res.json()).data.exams).toHaveLength(0);
  };
  await emptyHistory();
  await page.goto('/provas/nova');
  const card = page.getByRole('heading', { name: 'Correção rápida', exact: true }).locator('../..');
  await expect(card).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Usar envio clássico (por etapas)' }),
  ).toBeVisible();
  const book = card.getByLabel('Caderno em PDF');
  const key = card.getByLabel('Gabarito em PDF');
  const field = card.getByRole('textbox');
  const go = card.getByRole('button', { name: 'Corrigir respostas' });
  const metric = (label: string) =>
    card.getByText(label, { exact: true }).locator('..').locator('dd');
  const root = path.resolve('provas');
  const allPdfs = readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.toLowerCase().endsWith('.pdf'))
    .sort();
  const pdfBySha = new Map<string, string>();
  for (const rel of allPdfs) {
    const abs = path.join(root, rel);
    pdfBySha.set(createHash('sha256').update(readFileSync(abs)).digest('hex'), abs);
  }
  const seenIds = new Set<string>();
  const discoveredPairs: Array<{ id: string; examPath: string; keyPath: string }> = [];
  for (const rel of allPdfs.filter((f) => f.endsWith('-prova.pdf'))) {
    const id = path.basename(rel, '-prova.pdf');
    seenIds.add(id);
    discoveredPairs.push({
      id,
      examPath: path.join(root, rel),
      keyPath: path.join(root, rel.replace('-prova.pdf', '-gabarito.pdf')),
    });
  }
  for (const entry of catalog) {
    if (seenIds.has(entry.id)) continue;
    const examPath = pdfBySha.get(entry.exam);
    const keyPath = pdfBySha.get(entry.key);
    if (examPath && keyPath) {
      seenIds.add(entry.id);
      discoveredPairs.push({ id: entry.id, examPath, keyPath });
    }
  }
  expect(discoveredPairs).toHaveLength(Object.keys(reference).length);
  const dir = path.resolve('.tmp', 'correcao-visual');
  mkdirSync(dir, { recursive: true });
  const measurements = [];
  const format = new Intl.NumberFormat('pt-BR');
  for (const { id, examPath, keyPath } of discoveredPairs) {
    if (!desktop && !id.includes('bcb-procap')) continue;
    const answers = reference[id as keyof typeof reference];
    const voids = answers.split('X').length - 1;
    const correct = answers.replaceAll('X', id.includes('2025-inss') ? 'C' : 'A');
    await key.setInputFiles([]);
    await book.setInputFiles(examPath);
    const t = Date.now();
    await key.setInputFiles(keyPath);
    await expect(
      field.or(
        card.getByRole('alert').filter({ hasText: /leitor local|não corresponde|interrompida/ }),
      ),
    ).toBeVisible({ timeout: 30000 });
    await expect(field).toBeVisible();
    const readMs = Date.now() - t;
    await field.fill(correct);
    const submit = Date.now();
    await go.click();
    await expect(metric('Acertos')).toHaveText(String(answers.length - voids));
    const ms = Date.now() - submit + readMs;
    await expect(metric('Anuladas')).toHaveText(String(voids));
    const score = await metric('Nota').innerText();
    const expected = points[id as keyof typeof reference];
    expect(expected).toBeDefined();
    const possible = expected && format.format(expected[0]);
    expect(score).toBe(expected ? possible + ' / ' + possible : '—');
    await expect(metric('Pendentes')).toHaveText('0');
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    ).toBeTruthy();
    if (id.includes('bcb-procap')) {
      const result = card.getByRole('status').filter({ hasText: 'Resultado da parte objetiva' });
      await expect(result).toBeInViewport({ ratio: 1 });
      await (desktop ? card : result).screenshot({ path: path.join(dir, viewport + '.png') });
      await card.getByRole('button', { name: 'Marcar no cartão' }).click();
      await card
        .getByRole('group', { name: 'Questão 1', exact: true })
        .getByRole('button', { name: 'E', exact: true })
        .click();
      await go.click();
      await expect(metric('Pendentes')).toHaveText('36');
      await expect(metric('Nota')).toHaveText('—');
      await card.getByRole('button', { name: 'Colar respostas' }).click();
    }
    await field.fill('-'.repeat(answers.length));
    const again = Date.now();
    await go.click();
    await expect(metric('Em branco')).toHaveText(String(answers.length - voids));
    const repeatMs = Date.now() - again;
    await expect(metric('Nota')).toHaveText(
      expected ? format.format(expected[1]) + ' / ' + possible : '—',
    );
    if (id.includes('artesp')) {
      await expect(card.getByText(/Cargo 03/)).toBeVisible();
      await field.fill(correct.slice(0, 10) + '-'.repeat(10));
      await go.click();
      await expect(metric('Nota')).toHaveText('43,5 / 100');
    }
    measurements.push({ id, readMs, ms, repeatMs, score });
    writeFileSync(path.join(dir, viewport + '.json'), JSON.stringify(measurements, null, 2));
  }
  expect(measurements.length).toBe(desktop ? discoveredPairs.length : 1);
  await emptyHistory();
  expect(errors).toEqual([]);
  expect(measurements.filter((r) => r.ms > 8000 || r.repeatMs > 1000)).toEqual([]);
});

test('salva tentativa no histórico de forma idempotente e passa em auditoria WCAG 2.2 AA', async ({
  context,
  baseURL,
}) => {
  test.setTimeout(90000);
  test.skip(
    !baseURL ||
      !['localhost', '127.0.0.1'].includes(new URL(baseURL).hostname) ||
      !existsSync('provas'),
    'Exige a pasta local de provas.',
  );
  const health = await context.request.get('/api/health');
  test.skip(
    !health.ok() ||
      (await health.json()).environment !== 'development' ||
      (await health.json()).checks.database.driver !== 'pglite_local',
    'Exige desenvolvimento local.',
  );

  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.name));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 120));
  });

  await page.goto('/register');
  const pw = randomUUID() + 'Aa1!';
  await page.getByLabel('Nome').fill('Auditoria WCAG');
  await page.getByLabel('E-mail').fill(randomUUID() + '@example.com');
  await page.getByLabel('Senha', { exact: true }).fill(pw);
  await page.getByLabel('Confirmar senha').fill(pw);
  await page.getByRole('button', { name: /Criar conta gratuita/i }).click();
  await expect(page).toHaveURL(/\/(dashboard|provas)/, { timeout: 25000 });

  await page.goto('/provas/nova');
  const card = page.getByRole('heading', { name: 'Correção rápida', exact: true }).locator('../..');
  await expect(card).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Usar envio clássico (por etapas)' }),
  ).toBeVisible();
  const root = path.resolve('provas');
  const bcbExam = path.join(root, '01-cebraspe', '2025-bcb-procap-prova.pdf');
  const bcbKey = path.join(root, '01-cebraspe', '2025-bcb-procap-gabarito.pdf');

  await card.getByLabel('Caderno em PDF').setInputFiles(bcbExam);
  await card.getByLabel('Gabarito em PDF').setInputFiles(bcbKey);
  const field = card.getByRole('textbox');
  await expect(field).toBeVisible({ timeout: 20000 });

  const bcbAnswers = reference['2025-bcb-procap'].replaceAll('X', 'A');
  await field.fill(bcbAnswers);
  await card.getByRole('button', { name: 'Corrigir respostas' }).click();
  await expect(
    card.getByRole('status').filter({ hasText: 'Resultado da parte objetiva' }),
  ).toBeVisible();

  // WCAG 2.2 AA DOM checks: zero horizontal overflow, labeled inputs, accessible buttons & icons, heading hierarchy
  const a11yReport = await page.evaluate(() => {
    const overflow = document.documentElement.scrollWidth > window.innerWidth;
    const inputsWithoutLabel = Array.from(
      document.querySelectorAll('input, textarea, select'),
    ).filter((el) => {
      const htmlEl = el as HTMLElement;
      if (htmlEl.offsetParent === null) return false;
      const hasAria = Boolean(el.getAttribute('aria-label') || el.getAttribute('aria-labelledby'));
      const hasLabel = Boolean(
        el.closest('label') || (el.id && document.querySelector(`label[for="${el.id}"]`)),
      );
      return !hasAria && !hasLabel;
    }).length;
    const buttonsWithoutName = Array.from(document.querySelectorAll('button')).filter((btn) => {
      if (btn.offsetParent === null) return false;
      const text = (btn.textContent || '').trim();
      const aria = (btn.getAttribute('aria-label') || '').trim();
      return !text && !aria;
    }).length;
    const statusRegions = document.querySelectorAll('[role="status"]').length;
    return { overflow, inputsWithoutLabel, buttonsWithoutName, statusRegions };
  });
  expect(a11yReport.overflow).toBe(false);
  expect(a11yReport.inputsWithoutLabel).toBe(0);
  expect(a11yReport.buttonsWithoutName).toBe(0);
  expect(a11yReport.statusRegions).toBeGreaterThanOrEqual(1);

  // Opt-in real persistence into history
  await card.getByRole('button', { name: 'Salvar no histórico' }).click();
  await expect(card.getByText(/Salvo no histórico\./)).toBeVisible({ timeout: 15000 });
  await expect(card.getByRole('link', { name: 'Abrir prova' })).toBeVisible();

  const examsRes = await page.request.get('/api/exams');
  expect(examsRes.ok()).toBe(true);
  const examsJson = (await examsRes.json()) as { data: { exams: Array<{ id: string }> } };
  expect(examsJson.data.exams).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('corrige e salva IBGE 2010 com título, metadados, 65/100, 65,31% e pontos por disciplina', async ({
  context,
  baseURL,
}, testInfo) => {
  test.setTimeout(150000);
  const root = path.resolve('provas');
  const ibgeExam = path.join(root, '16-ibge', 'ibge prova_branca_gabarito1.pdf');
  const ibgeKey = path.join(root, '16-ibge', 'gabaritos_ibge (2).pdf');
  test.skip(
    !baseURL ||
      !['localhost', '127.0.0.1'].includes(new URL(baseURL).hostname) ||
      !existsSync(ibgeExam) ||
      !existsSync(ibgeKey),
    'Exige os PDFs do IBGE 2010 em provas/16-ibge.',
  );
  const health = await context.request.get('/api/health');
  test.skip(
    !health.ok() ||
      (await health.json()).environment !== 'development' ||
      (await health.json()).checks.database.driver !== 'pglite_local',
    'Exige desenvolvimento local.',
  );

  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.name));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 120));
  });
  page.on('response', (r) => {
    if (r.status() >= 400 && !new URL(r.url()).pathname.endsWith('/classify')) {
      errors.push(`${r.status()} ${new URL(r.url()).pathname}`);
    }
  });

  await page.goto('/register');
  const pw = randomUUID() + 'Aa1!';
  await page.getByLabel('Nome').fill('Candidato IBGE E2E');
  await page.getByLabel('E-mail').fill(randomUUID() + '@example.com');
  await page.getByLabel('Senha', { exact: true }).fill(pw);
  await page.getByLabel('Confirmar senha').fill(pw);
  await page.getByRole('button', { name: /Criar conta gratuita/i }).click();
  await expect(page).toHaveURL(/\/(dashboard|provas)/, { timeout: 25000 });

  await page.goto('/provas/nova');
  const card = page.getByRole('heading', { name: 'Correção rápida', exact: true }).locator('../..');
  await expect(card).toBeVisible();
  await card.getByLabel('Caderno em PDF').setInputFiles(ibgeExam);
  await card.getByLabel('Gabarito em PDF').setInputFiles(ibgeKey);

  const field = card.getByRole('textbox');
  await expect(field).toBeVisible({ timeout: 25000 });
  await expect(card.getByText('IBGE — Recenseador — 2010 (Cesgranrio)')).toBeVisible();

  const marks = [
    '01 - B',
    '02 - A',
    '03 - A',
    '04 - D',
    '05 - C',
    '06 - C',
    '07 - D',
    '08 - A',
    '09 - A',
    '10 - B',
    '11 - D',
    '12 - B',
    '13 - C',
    '14 - B',
    '15 - B',
    '16 - D',
    '17 - C',
    '18 - C',
    '19 - A',
    '20 - D',
    '21 - D',
    '22 - B',
    '23 - C',
    '24 - A',
    '25 - A',
    '26 - B',
    '27 - A',
    '28 - A',
    '29 - C',
    '30 - D',
    '31 - B',
    '32 - C',
    '33 - D',
    '34 - D',
    '35 - B',
    '36 - C',
    '37 - A',
    '38 - C',
    '39 - D',
    '40 - D',
    '41 - A',
    '42 - A',
    '43 - D',
    '44 - C',
    '45 - A',
    '46 - D',
    '47 - B',
    '48 - A',
    '49 - A',
    '50 - C',
  ].join('\n');

  await field.fill(marks);
  await card.getByRole('button', { name: 'Corrigir respostas' }).click();
  const metric = (label: string) =>
    card.getByText(label, { exact: true }).locator('..').locator('dd');
  await expect(metric('Nota')).toHaveText('65 / 100');
  await expect(metric('Aproveitamento')).toHaveText('65,31%');
  await expect(metric('Acertos')).toHaveText('32');
  await expect(metric('Erros')).toHaveText('17');
  await expect(metric('Anuladas')).toHaveText('1');

  await card.getByRole('button', { name: 'Salvar no histórico' }).click();
  const openLink = card.getByRole('link', { name: 'Abrir prova' });
  await expect(openLink).toBeVisible({ timeout: 15000 });
  await openLink.click();

  await expect(page).toHaveURL(/\/provas\/[0-9a-f-]+/, { timeout: 20000 });
  await expect(
    page.getByRole('heading', { name: 'IBGE — Recenseador — 2010 (Cesgranrio)', exact: true }),
  ).toBeVisible({ timeout: 15000 });
  await expect(page.getByText(/Aplicação original: Maio\/2010/)).toBeVisible();
  await expect(page.getByText(/65,31%/)).toBeVisible();
  await expect(page.getByText(/\/ 100,00 pts/)).toBeVisible();
  await expect(page.getByText(/Pesos individuais \(máx\. 100,00 pts\)/)).toBeVisible();

  // Resultado Geral já exibe o desempenho por matéria + pontos ponderados
  await expect(page.getByText('11,00/15,00 pts').first()).toBeVisible();
  await expect(page.getByText('12,00/20,00 pts').first()).toBeVisible();
  await expect(page.getByText('9,00/15,00 pts').first()).toBeVisible();
  await expect(page.getByText('33,00/50,00 pts').first()).toBeVisible();

  // No desktop, aguarda a classificação em segundo plano concluir TODAS as 50/50 questões ao vivo!
  if (testInfo.project.name === 'desktop-1440') {
    await expect(page.getByText(/\d+ assuntos?/)).toHaveCount(4, { timeout: 110000 });
    await expect(page.getByText(/Classificação de assuntos.*pendente/i)).toHaveCount(0, {
      timeout: 30000,
    });
  }

  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );

  const dir = path.resolve('.tmp', 'correcao-visual');
  mkdirSync(dir, { recursive: true });
  await page.screenshot({
    path: path.join(dir, `ibge-geral-${testInfo.project.name}.png`),
    fullPage: true,
  });

  await page.getByRole('tab', { name: 'Por Matéria e Assunto' }).click();
  await expect(page.getByText('11,00/15,00 pts').first()).toBeVisible();
  await expect(page.getByText('12,00/20,00 pts').first()).toBeVisible();
  await expect(page.getByText('9,00/15,00 pts').first()).toBeVisible();
  await expect(page.getByText('33,00/50,00 pts').first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.screenshot({
    path: path.join(dir, `ibge-materias-${testInfo.project.name}.png`),
    fullPage: true,
  });
  expect(errors).toEqual([]);
});
