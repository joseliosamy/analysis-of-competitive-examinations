import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  importHistoricalDataPackage,
  parseCsvRows,
} from '@/modules/cutoff-simulator/package-importer';
import { createIsolatedTestDatabase } from '@/server/db';
import {
  contestCutoffObservations,
  contestRoles,
  contestScoringRules,
  contestSummonsEvents,
  contestVacancies,
  historicalContests,
  historicalStagingRecords,
  users,
} from '@/server/db/schema';
import { eq } from 'drizzle-orm';

describe('Marco 9.1 (Complementar) — Pipeline ETL de Pacote Historico, Dry-Run, Idempotencia e Anti-PII', () => {
  let dbHandle: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;
  let userId: string;
  let tmpDir: string;

  beforeAll(async () => {
    dbHandle = await createIsolatedTestDatabase();
    const [u] = await dbHandle.db
      .insert(users)
      .values({ name: 'ETL Tester', email: 'etl-test@example.com' })
      .returning({ id: users.id });
    userId = u!.id;

    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hist-pkg-test-'));
    fs.mkdirSync(path.join(tmpDir, '03-clean-data'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, '04-quality'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, '05-mappings'), { recursive: true });

    const write = (sub: string, file: string, content: unknown) =>
      fs.writeFileSync(
        path.join(tmpDir, sub, file),
        typeof content === 'string' ? content : JSON.stringify(content, null, 2),
      );

    write('03-clean-data', 'contests.json', [
      {
        contest_key: 'inss_2022',
        name: { original: 'INSS 2022', normalized: 'INSS 2022' },
        institution_key: 'inst_inss',
        examining_board: { original: 'Cebraspe', board_key: 'board_cebraspe' },
        sphere: 'federal',
        exam_year: 2022,
        status: 'vigente_prorrogado',
      },
      {
        contest_key: 'amprev_no_year',
        name: { original: 'AMPREV Sem Edital', normalized: 'AMPREV Sem Edital' },
        institution_key: 'inst_inss',
        sphere: 'estadual',
        exam_year: null,
        notice_year: null,
        status: 'comissao_instituida_sem_edital',
      },
    ]);
    write('03-clean-data', 'sources.json', [
      {
        source_key: 's_sec',
        document_name: 'Artigo secundário',
        url: 'https://example.com/inss22',
        verification_status: 'fonte_secundaria',
      },
    ]);
    write('03-clean-data', 'jobs.json', [
      {
        job_key: 'inss_2022__tss',
        contest_key: 'inss_2022',
        name: { original: 'Técnico', normalized: 'Técnico do Seguro Social' },
        education_level: 'medio',
      },
    ]);
    write('03-clean-data', 'locations.json', [
      {
        location_key: 'gex_sp',
        name: { original: 'GEX SP', normalized: 'GEX São Paulo' },
        location_type: 'gerencia_executiva',
        uf: 'SP',
      },
      {
        location_key: 'loc_br_nacional',
        name: { original: 'Nacional', normalized: 'Brasil' },
        location_type: 'nacional',
      },
    ]);
    write('03-clean-data', 'vacancies.json', [
      {
        vacancy_key: 'v1',
        contest_key: 'inss_2022',
        job_key: null,
        location_key: 'loc_br_nacional',
        modality_key: 'todas_modalidades',
        vacancy_scope: 'contest_multi_job_total',
        vagas_imediatas: 1000,
        source_keys: ['s_sec'],
      },
    ]);
    write('03-clean-data', 'scoring_rules.json', [
      {
        scoring_key: 'rule_1',
        contest_key: 'inss_2022',
        job_key: 'inss_2022__tss',
        stage: '1_etapa_objetiva',
        score_type: 'official_raw_net_score',
        pontuacao_maxima: 120,
        formula: 'acertos - erros',
        source_keys: ['s_sec'],
      },
    ]);
    write('03-clean-data', 'historical_scores.json', [
      {
        cutoff_key: 'hs_1',
        contest_key: 'inss_2022',
        job_key: 'inss_2022__tss',
        location_key: 'gex_sp',
        modality: { original: 'AC', modality_key: 'ampla_concorrencia' },
        reference_type: 'last_immediate_vacancy',
        stage: '1_etapa_objetiva',
        score_component: 'objective_exam',
        score: { value: 99, maximum: 120, scoring_key: 'rule_1' },
        verification_status: 'fonte_secundaria',
        source_keys: ['s_sec'],
      },
    ]);
    write('03-clean-data', 'classifications.json', [
      {
        classification_key: 'cls_agg_1',
        contest_key: 'inss_2022',
        approved_total: 3144,
        position: null,
        score: null,
      },
    ]);
    write('03-clean-data', 'appointments.json', [
      {
        event_key: 'ev_1',
        contest_key: 'inss_2022',
        job_key: null,
        location_key: 'loc_br_nacional',
        modality_key: 'todas_modalidades',
        event_type: 'nomeacao',
        event_date: null,
        document_ref: 'Portaria sem dia exato',
        verification_status: 'oficial_definitivo',
        source_keys: ['s_sec'],
      },
    ]);
    write('05-mappings', 'institution_mapping.json', [
      { institution_key: 'inst_inss', normalized_name: 'INSS', acronym: 'INSS' },
    ]);
    write('05-mappings', 'modality_mapping.json', [
      { modality_key: 'ampla_concorrencia', normalized_name: 'Ampla Concorrência' },
      { modality_key: 'todas_modalidades', normalized_name: 'Todas as Modalidades' },
    ]);
    write(
      '04-quality',
      'pending_records.csv',
      'issue_key,problem\npend_1,"PDF oficial pendente"\n',
    );
    write(
      '04-quality',
      'inconsistencies.csv',
      'issue_key,problem,status\ninc_1,"Nota secundaria",pendente_validacao_primaria\n',
    );
    write('04-quality', 'duplicates.csv', 'duplicate_key,reason\ndup_1,"Duplicata CSV"\n');
  });

  afterAll(async () => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    await dbHandle.close();
  });

  it('parseia CSV com aspas e virgulas internas corretamente', () => {
    const rows = parseCsvRows('a,b\n1,"texto, com virgula"\n2,"aspas ""internas"""');
    expect(rows).toEqual([
      { a: '1', b: 'texto, com virgula' },
      { a: '2', b: 'aspas "internas"' },
    ]);
  });

  it('executa dry-run sem gravar, importa com commit preservando ressalvas e garante 100% de idempotencia na reimportacao', async () => {
    // 1. Dry-run nao grava nada
    const dry = await importHistoricalDataPackage({
      db: dbHandle.db,
      userId,
      packageDir: tmpDir,
      mode: 'dry-run',
      targetDriver: 'pglite_test',
    });
    expect(dry.errors).toEqual([]);
    expect(dry.piiHits).toBe(0);
    expect(dry.counters.contests.pending).toBe(1);
    const contestsAfterDry = await dbHandle.db
      .select()
      .from(historicalContests)
      .where(eq(historicalContests.userId, userId));
    expect(contestsAfterDry).toHaveLength(0);

    // 2. Commit #1 grava corretamente e preserva concurso sem ano + classificacao agregada em staging
    const c1 = await importHistoricalDataPackage({
      db: dbHandle.db,
      userId,
      packageDir: tmpDir,
      mode: 'commit',
      targetDriver: 'pglite_test',
    });
    expect(c1.errors).toEqual([]);
    expect(c1.counters.contests.imported).toBe(1);
    expect(c1.counters.contests.pending).toBe(1);
    expect(c1.counters.roles.imported).toBe(1);
    expect(c1.counters.vacancies.imported).toBe(1);
    expect(c1.counters.scoringRules.imported).toBe(1);
    expect(c1.counters.historicalScores.imported).toBe(1);
    expect(c1.counters.appointments.imported).toBe(1);
    expect(c1.counters.classifications.pending).toBe(1);

    // Verifica que nota secundaria NAO foi promovida para OFFICIAL_VERIFIED
    const obsRows = await dbHandle.db
      .select()
      .from(contestCutoffObservations)
      .where(eq(contestCutoffObservations.userId, userId));
    expect(obsRows[0]?.verificationStatus).toBe('SECONDARY');

    // Verifica vaga multi-cargo com roleId=null e evento sem dia sintetico (eventDate=null)
    const vacRows = await dbHandle.db
      .select()
      .from(contestVacancies)
      .where(eq(contestVacancies.userId, userId));
    expect(vacRows[0]?.roleId).toBeNull();
    const evRows = await dbHandle.db
      .select()
      .from(contestSummonsEvents)
      .where(eq(contestSummonsEvents.userId, userId));
    expect(evRows[0]?.eventDate).toBeNull();

    // 3. Commit #2 (idempotencia): ZERO duplicidades criadas!
    const c2 = await importHistoricalDataPackage({
      db: dbHandle.db,
      userId,
      packageDir: tmpDir,
      mode: 'commit',
      targetDriver: 'pglite_test',
    });
    expect(c2.counters.contests.imported).toBe(0);
    expect(c2.counters.contests.skipped).toBe(2);
    expect(c2.counters.roles.imported).toBe(0);
    expect(c2.counters.roles.skipped).toBe(1);
    expect(c2.counters.scoringRules.imported).toBe(0);
    expect(c2.counters.historicalScores.imported).toBe(0);
    expect(c2.counters.appointments.imported).toBe(0);

    const allContests = await dbHandle.db
      .select()
      .from(historicalContests)
      .where(eq(historicalContests.userId, userId));
    const allRoles = await dbHandle.db
      .select()
      .from(contestRoles)
      .where(eq(contestRoles.userId, userId));
    const allRules = await dbHandle.db
      .select()
      .from(contestScoringRules)
      .where(eq(contestScoringRules.userId, userId));
    const allStaging = await dbHandle.db
      .select()
      .from(historicalStagingRecords)
      .where(eq(historicalStagingRecords.userId, userId));

    expect(allContests).toHaveLength(1);
    expect(allRoles).toHaveLength(1);
    expect(allRules).toHaveLength(1);
    expect(allStaging.length).toBeGreaterThanOrEqual(4);
  });
});
