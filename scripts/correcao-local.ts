import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';
import { z } from 'zod';
import catalog from '../services/extractor/verified_pairs.json';
import {
  gradeLocal,
  localReadingSchema,
  type LocalReading,
} from '../src/modules/processing/parallel-score';
import type { ScoringRuleConfig } from '../src/modules/assessment/engine';
import { resolveLocalRule } from '../src/modules/processing/parallel-rules';

const root = process.cwd();
const worker = path.join(root, 'services', 'extractor');
const executable = process.platform === 'win32' ? ['Scripts', 'python.exe'] : ['bin', 'python'];
const python =
  [worker, path.join(root, 'poc')]
    .map((dir) => path.join(dir, '.venv', ...executable))
    .find(existsSync) ?? (process.platform === 'win32' ? 'python' : 'python3');
const output = (s: string) => process.stdout.write(s + '\n');

type Pair = { exam: string; key: string };
function loadOptionalLocalKeys(): Record<string, string> {
  const localEnvPath = path.join(root, '.env.local');
  const fileEnv = existsSync(localEnvPath) ? parseEnv(readFileSync(localEnvPath, 'utf8')) : {};
  const geminiKey = (process.env.GEMINI_API_KEY || fileEnv.GEMINI_API_KEY || '').trim();
  const ocrKey = (process.env.OCR_SPACE_API_KEY || fileEnv.OCR_SPACE_API_KEY || '').trim();
  const model = (
    process.env.GEMINI_CLASSIFIER_MODEL ||
    fileEnv.GEMINI_CLASSIFIER_MODEL ||
    ''
  ).trim();
  return {
    ...(geminiKey ? { GEMINI_API_KEY: geminiKey } : {}),
    ...(ocrKey ? { OCR_SPACE_API_KEY: ocrKey } : {}),
    ...(model ? { GEMINI_CLASSIFIER_MODEL: model } : {}),
  };
}

function runReader(requests: Pair[]) {
  const res = spawnSync(python, [path.join(worker, 'parallel_reader.py')], {
    encoding: 'utf8',
    input: JSON.stringify(requests),
    timeout: 240000,
    env: {
      ...process.env,
      ...loadOptionalLocalKeys(),
      PYTHONUTF8: '1',
      PYTHONDONTWRITEBYTECODE: '1',
    },
  });
  if (res.error || res.status !== 0) throw new Error(res.error?.message ?? res.stderr.slice(-450));
  const lines = res.stdout.trim().split(/\r?\n/);
  if (lines.length !== requests.length) throw new Error('Resposta incompleta do leitor.');
  return lines.map((line) =>
    z.union([z.object({ error: z.string() }), localReadingSchema]).parse(JSON.parse(line)),
  );
}

function weightsFor(id: string, n: number) {
  if (id === '2010-ibge-recenseador-prova-branca-gab1') {
    // Ten five-question groups printed in item 01-a of the booklet.
    return [1, 2, 1.5, 2.5, 1, 2, 1, 2, 3, 4][Math.floor((n - 1) / 5)]!;
  }
  if (id.startsWith('2023-banco-do-brasil-'))
    return n <= 10 || (n >= 16 && n <= 20) || n >= 26 ? 1.5 : 1;
  if (id === '2009-sejuc-rn-agente-penitenciario') {
    if (n <= 5 || (n >= 16 && n <= 20) || (n >= 31 && n <= 40)) return 1;
    return n <= 30 ? 2 : n <= 50 ? 1.5 : 2.5;
  }
  return 1;
}

// Test-only rules exercise the canonical engine even when the edital is absent.
function exercise(reading: LocalReading, truth: string, id: string) {
  if (reading.id !== id || reading.answers !== truth) throw new Error('Divergência no gabarito.');
  const key = [...truth];
  const wrong = key.map((c) =>
    reading.choices[0] === c ? reading.choices[1] : reading.choices[0],
  );
  const correct = key.map((c) => (c === 'X' ? reading.choices[0] : c));
  const scenarios = [
    correct,
    wrong,
    key.map(() => '-'),
    key.map((_, i) => [correct[i], wrong[i], '-'][i % 3]),
    key.map((_, i) => (i % 4 === 0 ? '?' : correct[i])),
  ];
  for (const [idx, marks] of scenarios.entries()) {
    const rule: ScoringRuleConfig = {
      pointsPerCorrect: 1,
      pointsPerBlank: 0,
      pointsPerWrong: idx === 1 ? -1 : -0.25,
      voidPolicy: idx === 3 ? 'AWARD_ALL' : 'EXCLUDE_FROM_TOTAL',
      allowNegativeScore: true,
    };
    const result = gradeLocal(reading, marks.join(''), rule);
    let sum = 0;
    let max = 0;
    let pending = 0;
    for (const [i, letter] of key.entries()) {
      const weight = weightsFor(id, i + 1);
      if ((reading.weights[i] ?? 1) !== weight)
        throw new Error('Peso divergente na questão ' + (i + 1));
      const expected =
        letter === 'X'
          ? 'VOID'
          : marks[i] === '?'
            ? 'PENDING'
            : marks[i] === '-'
              ? 'BLANK'
              : marks[i] === letter
                ? 'CORRECT'
                : 'INCORRECT';
      if (result.outcomes[i] !== expected)
        throw new Error('Estado divergente na questão ' + (i + 1));
      if (expected === 'PENDING') pending++;
      if (expected === 'VOID' && idx !== 3) continue;
      max += weight;
      if (expected === 'CORRECT' || expected === 'VOID') sum += weight;
      if (expected === 'INCORRECT') sum -= weight * (idx === 1 ? 1 : 0.25);
    }
    if (
      result.pending !== pending ||
      result.score !== (pending ? null : sum) ||
      result.possible !== (pending ? null : max)
    )
      throw new Error('Pontuação simulada divergente no cenário ' + (idx + 1));
  }
  return scenarios.length;
}

async function benchmark() {
  const { points } = await import('../tests/fixtures/parallel-points');
  const start = performance.now();
  const truth = z
    .record(z.string(), z.string())
    .parse(JSON.parse(readFileSync(path.join(worker, 'tests', 'corpus_keys.json'), 'utf8')));
  const base = path.join(root, 'provas');
  const allPdfs = readdirSync(base, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.toLowerCase().endsWith('.pdf'))
    .sort();
  const pdfBySha = new Map<string, string>();
  for (const rel of allPdfs) {
    const abs = path.join(base, rel);
    const sha = createHash('sha256').update(readFileSync(abs)).digest('hex');
    pdfBySha.set(sha, abs);
  }
  const seenIds = new Set<string>();
  const pairs: Array<{ exam: string; key: string; id: string }> = [];
  for (const rel of allPdfs.filter((f) => f.endsWith('-prova.pdf'))) {
    const id = path.basename(rel, '-prova.pdf');
    seenIds.add(id);
    pairs.push({
      exam: path.join(base, rel),
      key: path.join(base, rel.replace(/-prova\.pdf$/, '-gabarito.pdf')),
      id,
    });
  }
  for (const entry of catalog) {
    if (seenIds.has(entry.id)) continue;
    const exam = pdfBySha.get(entry.exam);
    const key = pdfBySha.get(entry.key);
    if (exam && key) {
      seenIds.add(entry.id);
      pairs.push({ exam, key, id: entry.id });
    }
  }
  if (!pairs.length) throw new Error('Nenhum par em provas/.');
  const requests = pairs.flatMap((pair, i) => [
    pair,
    pair,
    { exam: pair.exam, key: pairs[(i + 2) % pairs.length]!.key },
  ]);
  const readings = runReader(requests);
  let scenarios = 0;
  const rows = pairs.map(({ id }, i) => {
    const first = readings[i * 3]!;
    const repeated = readings[i * 3 + 1]!;
    const swapped = readings[i * 3 + 2]!;
    const t = performance.now();
    try {
      if ('error' in first) throw new Error(first.error);
      if ('error' in repeated || !repeated.cached || first.cached)
        throw new Error('Falha no reaproveitamento.');
      if (!('error' in swapped) || !swapped.error.includes('catálogo'))
        throw new Error('Troca de gabarito não detectada.');
      const ref = truth[id];
      if (!ref) throw new Error('Falta referência independente.');
      const cold = exercise(first, ref, id);
      const profile = resolveLocalRule(first);
      const expected = points[id as keyof typeof points];
      if (!profile || !expected) throw new Error('Faltam as regras ou a referência de pontuação.');
      const right = ref.replaceAll('X', first.choices[0]!);
      const partial = [...right]
        .map((c, i) =>
          i === ref.search(/[^X]/) || i === ref.replace(/X+$/, '').length - 1 ? c : '-',
        )
        .join('');
      const obtained = [right, '-'.repeat(ref.length), partial].map(
        (m) => gradeLocal(first, m, profile.rule).score,
      );
      if (obtained.some((v, i) => v !== expected[i]))
        throw new Error('Divergência na nota da parte objetiva.');
      const elapsed = first.readMs + performance.now() - t;
      const warmStart = performance.now();
      const warm = exercise(repeated, ref, id);
      const cachedMs = Math.ceil(repeated.readMs + performance.now() - warmStart);
      scenarios += cold + warm + obtained.length;
      const ms = Math.ceil(elapsed);
      const ok = ms <= 8000 && cachedMs <= 1000;
      output(
        (ok ? 'OK ' : 'ATRASO ') +
          id +
          ' | ' +
          ref.length +
          ' itens | ' +
          ms +
          ' ms | repetição ' +
          cachedMs +
          ' ms',
      );
      return {
        id,
        ok,
        ms,
        cachedMs,
        questions: ref.length,
        page: first.page,
        version: first.version,
        provisional: first.provisional,
        expected,
        obtained,
        sources: profile.sources,
      };
    } catch (e) {
      const error = e instanceof Error ? e.message : 'Erro inesperado';
      output('FALHA ' + id + ' | ' + error);
      return { id, ok: false, error };
    }
  });
  const elapsedMs = Math.round(performance.now() - start);
  const passed = rows.filter((x) => x.ok).length;
  const dir = path.join(root, '.tmp');
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    path.join(dir, 'correcao-v2.json'),
    JSON.stringify({ elapsedMs, passed, scenarios, rows }, null, 2),
  );
  output(
    passed +
      '/' +
      pairs.length +
      ' pares | ' +
      scenarios +
      ' simulações | ' +
      elapsedMs +
      ' ms no lote. Relatório em .tmp/correcao-v2.json',
  );
  output(
    'Leitura e cálculo com regras de teste e dos editais. Sem upload, IA, banco ou navegador.',
  );
  if (
    passed !== pairs.length ||
    pairs.length !== Object.keys(truth).length ||
    new Set(pairs.map((p) => p.id)).size !== pairs.length
  )
    process.exitCode = 1;
}

function correct([exam, key, answers]: string[]) {
  if (!exam || !key || !answers)
    throw new Error(
      'Uso: npm.cmd run correcao:local -- "prova.pdf" "gabarito.pdf" "respostas.txt"',
    );
  const start = performance.now();
  const reading = runReader([{ exam, key }])[0]!;
  if ('error' in reading) throw new Error(reading.error);
  const marks = readFileSync(answers, 'utf8');
  const profile = resolveLocalRule(reading);
  const result = gradeLocal(reading, marks, profile?.rule);
  const elapsed = Math.ceil(performance.now() - start);
  output(
    'Questões ' +
      reading.answers.length +
      ' | Acertos ' +
      result.correct +
      ' | Erros ' +
      result.wrong +
      ' | Em branco ' +
      result.blank +
      ' | Anuladas ' +
      result.void +
      ' | Pendentes ' +
      result.pending,
  );
  output(
    'Aproveitamento ' +
      (result.accuracy === null ? '—' : result.accuracy + '%') +
      ' | ' +
      elapsed +
      ' ms',
  );
  if (reading.provisional) output('Gabarito provisório.');
  if (profile?.note) output(profile.note);
  if (result.score !== null && profile) {
    output('Nota objetiva calculada ' + result.score + ' de ' + result.possible);
    for (const source of profile.sources) output('Edital (' + source.section + ') ' + source.url);
  } else if (result.pending)
    output('Há respostas pendentes. Use - para deixar uma questão em branco.');
  else output('Pontuação oficial pendente de confirmação das regras do edital.');
}

try {
  if (process.argv[2] === '--test') void benchmark().catch(reportFailure);
  else correct(process.argv.slice(2));
} catch (e) {
  reportFailure(e);
}
function reportFailure(e: unknown) {
  process.stderr.write((e instanceof Error ? e.message : 'Erro inesperado.') + '\n');
  process.exitCode = 1;
}
