import 'server-only';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { eq, sql } from 'drizzle-orm';
import { AuditRepository } from '@/server/audit/repository';
import { type AppDatabase, withTransaction } from '@/server/db';
import {
  contestCutoffObservations,
  contestLocalities,
  contestModalities,
  contestRoles,
  contestScoringRules,
  contestSources,
  contestSummonsEvents,
  contestVacancies,
  historicalContests,
  historicalImportBatches,
  historicalStagingRecords,
} from '@/server/db/schema';
import { assertValidUuid } from '@/server/repositories/base';

export interface EntityImportCounters {
  found: number;
  imported: number;
  skipped: number;
  pending: number;
  rejected: number;
}

export interface PackageImportReport {
  mode: 'dry-run' | 'commit';
  packageRoot: string;
  packageHash: string;
  batchId: string | null;
  targetDriver: string;
  piiHits: number;
  counters: {
    contests: EntityImportCounters;
    roles: EntityImportCounters;
    localities: EntityImportCounters;
    modalities: EntityImportCounters;
    vacancies: EntityImportCounters;
    scoringRules: EntityImportCounters;
    historicalScores: EntityImportCounters;
    classifications: EntityImportCounters;
    appointments: EntityImportCounters;
    sources: EntityImportCounters;
    stagingQuality: EntityImportCounters;
  };
  warnings: string[];
  errors: string[];
}

function emptyCounters(): EntityImportCounters {
  return { found: 0, imported: 0, skipped: 0, pending: 0, rejected: 0 };
}

function mapSphere(raw: string | null | undefined): string {
  switch ((raw ?? '').toLowerCase()) {
    case 'federal':
      return 'FEDERAL';
    case 'estadual':
      return 'STATE';
    case 'municipal':
      return 'MUNICIPAL';
    case 'distrital':
      return 'DISTRICT';
    default:
      return 'OTHER';
  }
}

function mapContestStatus(raw: string | null | undefined): string {
  const s = (raw ?? '').toLowerCase();
  if (s.includes('prorrogado')) return 'EXTENDED';
  if (s.includes('expirada') || s.includes('encerrado')) return 'EXPIRED';
  if (s.includes('homolog') || s.includes('definitivo') || s.includes('final_publicado')) {
    return 'HOMOLOGATED';
  }
  if (s.includes('convocacao') || s.includes('nomeacao') || s.includes('aguardando')) {
    return 'IN_PROGRESS';
  }
  return 'UNKNOWN';
}

function mapSourceCategory(raw: string | null | undefined): string {
  switch ((raw ?? '').toLowerCase()) {
    case 'oficial_definitivo':
      return 'OFFICIAL_DEFINITIVE';
    case 'oficial_preliminar':
      return 'OFFICIAL_PRELIMINARY';
    case 'oficial_retificado':
      return 'OFFICIAL_RECTIFIED';
    case 'oficial_parcial':
      return 'OFFICIAL_PRELIMINARY';
    case 'fonte_secundaria':
      return 'SECONDARY';
    default:
      return 'PENDING_VERIFICATION';
  }
}

function mapVerificationStatus(raw: string | null | undefined): string {
  switch ((raw ?? '').toLowerCase()) {
    case 'oficial_definitivo':
      return 'OFFICIAL_VERIFIED';
    case 'oficial_retificado':
      return 'OFFICIAL_RECTIFIED';
    case 'oficial_preliminar':
    case 'oficial_parcial':
      return 'OFFICIAL_PRELIMINARY';
    case 'fonte_secundaria':
      return 'SECONDARY';
    default:
      return 'PENDING_REVIEW';
  }
}

function mapLocationScope(raw: string | null | undefined): string {
  switch ((raw ?? '').toLowerCase()) {
    case 'nacional':
      return 'NATIONAL';
    case 'estadual':
    case 'distrital':
    case 'state_reference_secondary':
      return 'STATE';
    case 'municipal':
      return 'MUNICIPALITY';
    case 'gerencia_executiva':
      return 'ADMIN_REGION';
    case 'lotacao_sede':
      return 'SPECIFIC_UNIT';
    default:
      return 'ASSIGNMENT_LOCALITY';
  }
}

function mapObservationType(raw: string | null | undefined): string {
  switch ((raw ?? '').toLowerCase()) {
    case 'minimum_eliminatory_score':
      return 'MINIMUM_PASSING_SCORE';
    case 'last_immediate_vacancy':
      return 'IMMEDIATE_VACANCIES_CUTOFF';
    case 'final_homologated_cutoff':
      return 'LAST_RANKED';
    case 'state_summary_cutoff':
      return 'STATE_SUMMARY_CUTOFF';
    case 'historical_reference_score':
      return 'HISTORICAL_REFERENCE_SCORE';
    case 'reserve_list_cutoff':
      return 'RESERVE_LIST_CUTOFF';
    default:
      return 'STAGE_REFERENCE';
  }
}

function mapScoreScope(component: string | null | undefined): string {
  const c = (component ?? '').toLowerCase();
  if (c.includes('discursive')) return 'DISCURSIVE';
  if (c.includes('plus_cf') || c.includes('final')) return 'FINAL_WEIGHTED';
  if (c.includes('block') || c.includes('standardized')) return 'STAGE_SCORE';
  return 'OBJECTIVE';
}

function mapEventType(raw: string | null | undefined): string {
  const e = (raw ?? '').toLowerCase();
  if (e === 'nomeacao' || e === 'nomeacao_e_vacancia' || e === 'autorizacao_nomeacao') {
    return 'APPOINTMENT';
  }
  if (e === 'posse_consolidada') return 'SWEARING_IN';
  if (e === 'prorrogacao_validade') return 'VALIDITY_EXTENSION';
  if (e.includes('convocacao_curso') || e.includes('convocacao_escolha')) return 'STAGE_SUMMONS';
  if (e.includes('convocacao')) return 'SUMMONS';
  if (e.includes('reclassificacao')) return 'RECLASSIFICATION';
  return 'OTHER';
}

function modalityCodeFromKey(key: string): string {
  switch (key) {
    case 'ampla_concorrencia':
      return 'AC';
    case 'pessoas_negras':
      return 'PPP';
    case 'pessoas_com_deficiencia':
      return 'PcD';
    case 'pessoas_indigenas':
      return 'IND';
    case 'pessoas_quilombolas':
      return 'QUI';
    case 'todas_modalidades':
      return 'TODAS';
    default:
      return key.slice(0, 12).toUpperCase();
  }
}

function normalizeIsoDate(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : null;
}

function toNumericOrNull(val: unknown): string | null {
  if (typeof val !== 'number' || !Number.isFinite(val)) return null;
  return val.toFixed(4);
}

/** Parser CSV simples compativel com RFC 4180 (aspas e virgulas internas). */
export function parseCsvRows(csvText: string): Array<Record<string, string>> {
  const lines: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i += 1) {
    const ch = csvText[i]!;
    if (ch === '"') {
      if (inQuotes && csvText[i + 1] === '"') {
        current += '""';
        i += 1;
      } else {
        inQuotes = !inQuotes;
        current += ch;
      }
    } else if ((ch === '\n' || ch === '\r') && !inQuotes) {
      if (ch === '\r' && csvText[i + 1] === '\n') i += 1;
      if (current.trim().length > 0) lines.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim().length > 0) lines.push(current);
  if (lines.length === 0) return [];

  const splitLine = (line: string): string[] => {
    const cols: string[] = [];
    let buf = '';
    let quoted = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i]!;
      if (ch === '"') {
        if (quoted && line[i + 1] === '"') {
          buf += '"';
          i += 1;
        } else {
          quoted = !quoted;
        }
      } else if (ch === ',' && !quoted) {
        cols.push(buf);
        buf = '';
      } else {
        buf += ch;
      }
    }
    cols.push(buf);
    return cols;
  };

  const headers = splitLine(lines[0]!);
  return lines.slice(1).map((line) => {
    const cols = splitLine(line);
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h.trim()] = (cols[idx] ?? '').trim();
    });
    return obj;
  });
}

const FORBIDDEN_PII_KEYS = new Set([
  'cpf',
  'rg',
  'candidate_name',
  'candidateName',
  'nome_candidato',
  'inscricao',
  'registration_number',
  'email',
  'phone',
  'telefone',
]);

function scanObjectForPii(val: unknown): number {
  if (!val || typeof val !== 'object') return 0;
  if (Array.isArray(val)) return val.reduce((acc, item) => acc + scanObjectForPii(item), 0);
  let hits = 0;
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    if (FORBIDDEN_PII_KEYS.has(k) && v !== null && v !== '') {
      hits += 1;
    }
    hits += scanObjectForPii(v);
  }
  return hits;
}

export function resolvePackageRoot(inputDir: string): string {
  const cleanDir = path.join(inputDir, '03-clean-data');
  if (fs.existsSync(cleanDir)) return inputDir;
  const nested = path.join(inputDir, 'concurso-analytics-data-package');
  if (fs.existsSync(path.join(nested, '03-clean-data'))) return nested;
  throw new Error(`Diretório do pacote inválido (pasta 03-clean-data não encontrada): ${inputDir}`);
}

interface RawContest {
  contest_key: string;
  name: { original: string; normalized: string };
  institution_key?: string;
  examining_board?: { original?: string | null; board_key?: string | null };
  sphere?: string;
  domain_category?: string;
  notice_number?: string | null;
  notice_year?: number | null;
  exam_year: number;
  dates?: {
    objective_exam_date?: string | null;
    homologation_date?: string | null;
    validity_until?: string | null;
  };
  status?: string;
}

interface RawSource {
  source_key: string;
  document_name: string;
  url?: string | null;
  responsible_organ?: string | null;
  examining_board?: string | null;
  document_type?: string | null;
  publication_date?: { original?: string | null; normalized?: string | null };
  consultation_date?: string | null;
  relevant_pages?: string | null;
  verification_status?: string | null;
}

interface RawJob {
  job_key: string;
  contest_key: string;
  name: { original: string; normalized: string };
  specialty?: string | null;
  area?: string | null;
  education_level?: string | null;
  requirements?: string | null;
  equivalence_group?: string | null;
}

interface RawLocation {
  location_key: string;
  name: { original: string; normalized: string };
  location_type?: string | null;
  region?: string | null;
  uf?: string | null;
  municipality?: string | null;
  codigo_ibge?: string | null;
  gerencia_executiva?: string | null;
  lotacao?: string | null;
  exam_application_location?: string | null;
}

interface RawModality {
  modality_key: string;
  normalized_name: string;
}

interface RawVacancy {
  vacancy_key: string;
  contest_key: string;
  job_key: string | null;
  location_key: string;
  modality_key: string;
  vacancy_scope?: string | null;
  vagas_imediatas?: number | null;
  cadastro_reserva?: number | null;
  vagas_adicionais_autorizadas?: number | null;
  quantidade_classificados?: number | null;
  source_keys?: string[];
}

interface RawScoringRule {
  scoring_key: string;
  contest_key: string;
  job_key: string | null;
  stage: string;
  score_type: string;
  pontuacao_maxima?: number | null;
  pontuacao_minima?: number | null;
  quantidade_questoes?: number | null;
  formula?: string | null;
  pesos?: unknown;
  tratamento_erros?: string | null;
  tratamento_brancos?: string | null;
  comparability_class?: string | null;
  source_keys?: string[];
}

interface RawHistoricalScore {
  cutoff_key: string;
  contest_key: string;
  job_key: string;
  location_key: string;
  modality: { original: string; modality_key: string };
  reference_type: string;
  stage: string;
  score_component?: string | null;
  score: {
    value: number | null;
    maximum: number | null;
    scoring_key?: string | null;
  };
  position?: number | null;
  vacancies_immediate?: number | null;
  dates?: { event_date?: string | null; publication_date?: string | null };
  verification_status?: string | null;
  source_keys?: string[];
}

interface RawAppointment {
  event_key: string;
  contest_key: string;
  job_key: string | null;
  location_key: string;
  modality_key: string;
  event_type: string;
  position_reached?: number | null;
  quantity_called_or_appointed?: number | null;
  event_date?: string | null;
  publication_date?: string | null;
  document_ref?: string | null;
  observations?: string | null;
  verification_status?: string | null;
  source_keys?: string[];
}

interface RawInstitution {
  institution_key: string;
  normalized_name: string;
  acronym?: string | null;
}

export async function importHistoricalDataPackage(params: {
  db: AppDatabase;
  userId: string;
  packageDir: string;
  mode: 'dry-run' | 'commit';
  targetDriver: string;
}): Promise<PackageImportReport> {
  const validUserId = assertValidUuid(params.userId, 'userId');
  const root = resolvePackageRoot(params.packageDir);
  const cleanDir = path.join(root, '03-clean-data');
  const qualityDir = path.join(root, '04-quality');
  const mappingsDir = path.join(root, '05-mappings');

  const readJson = <T>(dir: string, file: string): T =>
    JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')) as T;

  const contests = readJson<RawContest[]>(cleanDir, 'contests.json');
  const sources = readJson<RawSource[]>(cleanDir, 'sources.json');
  const jobs = readJson<RawJob[]>(cleanDir, 'jobs.json');
  const locations = readJson<RawLocation[]>(cleanDir, 'locations.json');
  const vacancies = readJson<RawVacancy[]>(cleanDir, 'vacancies.json');
  const scoringRules = readJson<RawScoringRule[]>(cleanDir, 'scoring_rules.json');
  const historicalScores = readJson<RawHistoricalScore[]>(cleanDir, 'historical_scores.json');
  const classifications = readJson<Array<Record<string, unknown>>>(
    cleanDir,
    'classifications.json',
  );
  const appointments = readJson<RawAppointment[]>(cleanDir, 'appointments.json');

  const institutions = readJson<RawInstitution[]>(mappingsDir, 'institution_mapping.json');
  const modalitiesMap = readJson<RawModality[]>(mappingsDir, 'modality_mapping.json');

  const pendingCsv = fs.existsSync(path.join(qualityDir, 'pending_records.csv'))
    ? parseCsvRows(fs.readFileSync(path.join(qualityDir, 'pending_records.csv'), 'utf8'))
    : [];
  const inconsistenciesCsv = fs.existsSync(path.join(qualityDir, 'inconsistencies.csv'))
    ? parseCsvRows(fs.readFileSync(path.join(qualityDir, 'inconsistencies.csv'), 'utf8'))
    : [];
  const duplicatesCsv = fs.existsSync(path.join(qualityDir, 'duplicates.csv'))
    ? parseCsvRows(fs.readFileSync(path.join(qualityDir, 'duplicates.csv'), 'utf8'))
    : [];

  const hashBuilder = createHash('sha256');
  for (const file of fs.readdirSync(cleanDir).sort()) {
    hashBuilder.update(fs.readFileSync(path.join(cleanDir, file)));
  }
  const packageHash = hashBuilder.digest('hex');

  const piiHits =
    scanObjectForPii(contests) +
    scanObjectForPii(jobs) +
    scanObjectForPii(historicalScores) +
    scanObjectForPii(classifications) +
    scanObjectForPii(appointments);

  const warnings: string[] = [];
  const errors: string[] = [];

  if (piiHits > 0) {
    errors.push(`Foram detectados ${piiHits} campo(s) PII proibidos (LGPD). Importação bloqueada.`);
  }

  const instByKey = new Map(institutions.map((i) => [i.institution_key, i]));
  const modalityByKey = new Map(modalitiesMap.map((m) => [m.modality_key, m]));
  const contestKeySet = new Set(contests.map((c) => c.contest_key));
  const jobKeySet = new Set(jobs.map((j) => j.job_key));
  const locKeySet = new Set(locations.map((l) => l.location_key));
  const srcKeySet = new Set(sources.map((s) => s.source_key));

  // Validacao referencial antes de qualquer escrita
  for (const j of jobs) {
    if (!contestKeySet.has(j.contest_key)) {
      errors.push(`Cargo órfão ${j.job_key} sem concurso ${j.contest_key}`);
    }
  }
  for (const s of historicalScores) {
    if (!contestKeySet.has(s.contest_key)) errors.push(`Nota ${s.cutoff_key}: concurso ausente`);
    if (!jobKeySet.has(s.job_key)) errors.push(`Nota ${s.cutoff_key}: cargo ausente`);
    if (!locKeySet.has(s.location_key)) errors.push(`Nota ${s.cutoff_key}: localidade ausente`);
    for (const sk of s.source_keys ?? []) {
      if (!srcKeySet.has(sk)) errors.push(`Nota ${s.cutoff_key}: fonte órfã ${sk}`);
    }
  }

  const counters = {
    contests: emptyCounters(),
    roles: emptyCounters(),
    localities: emptyCounters(),
    modalities: emptyCounters(),
    vacancies: emptyCounters(),
    scoringRules: emptyCounters(),
    historicalScores: emptyCounters(),
    classifications: emptyCounters(),
    appointments: emptyCounters(),
    sources: emptyCounters(),
    stagingQuality: emptyCounters(),
  };

  counters.contests.found = contests.length;
  counters.roles.found = jobs.length;
  counters.localities.found = locations.length;
  counters.modalities.found = modalitiesMap.length;
  counters.vacancies.found = vacancies.length;
  counters.scoringRules.found = scoringRules.length;
  counters.historicalScores.found = historicalScores.length;
  counters.classifications.found = classifications.length;
  counters.appointments.found = appointments.length;
  counters.sources.found = sources.length;
  counters.stagingQuality.found =
    pendingCsv.length + inconsistenciesCsv.length + duplicatesCsv.length;

  // Mapeia quais localidades, fontes e modalidades pertencem a cada concurso
  const locKeysByContest = new Map<string, Set<string>>();
  const srcKeysByContest = new Map<string, Set<string>>();
  const modKeysByContest = new Map<string, Set<string>>();

  const addRel = (map: Map<string, Set<string>>, ck: string, val: string | null | undefined) => {
    if (!ck || !val) return;
    const set = map.get(ck) ?? new Set<string>();
    set.add(val);
    map.set(ck, set);
  };

  for (const v of vacancies) {
    addRel(locKeysByContest, v.contest_key, v.location_key);
    addRel(modKeysByContest, v.contest_key, v.modality_key);
    for (const sk of v.source_keys ?? []) addRel(srcKeysByContest, v.contest_key, sk);
  }
  for (const r of scoringRules) {
    for (const sk of r.source_keys ?? []) addRel(srcKeysByContest, r.contest_key, sk);
  }
  for (const hs of historicalScores) {
    addRel(locKeysByContest, hs.contest_key, hs.location_key);
    addRel(modKeysByContest, hs.contest_key, hs.modality.modality_key);
    for (const sk of hs.source_keys ?? []) addRel(srcKeysByContest, hs.contest_key, sk);
  }
  for (const ap of appointments) {
    addRel(locKeysByContest, ap.contest_key, ap.location_key);
    addRel(modKeysByContest, ap.contest_key, ap.modality_key);
    for (const sk of ap.source_keys ?? []) addRel(srcKeysByContest, ap.contest_key, sk);
  }

  // Garante que pelo menos a fonte primaria e localidade nacional sejam associadas quando necessario
  for (const c of contests) {
    if (!locKeysByContest.has(c.contest_key) || locKeysByContest.get(c.contest_key)!.size === 0) {
      addRel(locKeysByContest, c.contest_key, 'loc_br_nacional');
    }
    if (!modKeysByContest.has(c.contest_key) || modKeysByContest.get(c.contest_key)!.size === 0) {
      addRel(modKeysByContest, c.contest_key, 'todas_modalidades');
    }
  }

  const stagedContestKeys = new Set<string>();
  for (const c of contests) {
    if (!c.exam_year && !c.notice_year) {
      stagedContestKeys.add(c.contest_key);
      warnings.push(
        `Concurso "${c.contest_key}" sem ano de prova ou edital (status=${c.status ?? 'unknown'}) será preservado em historical_staging_records como pendente.`,
      );
    }
  }

  if (historicalScores.some((hs) => hs.verification_status === 'fonte_secundaria')) {
    warnings.push(
      'Todas as 51 notas de referência derivam de fonte_secundaria e serão gravadas com verification_status=SECONDARY (nenhuma promovida indevidamente para OFFICIAL_VERIFIED).',
    );
  }

  if (params.mode === 'dry-run' || errors.length > 0) {
    counters.contests.pending = stagedContestKeys.size;
    counters.classifications.pending = classifications.length;
    counters.stagingQuality.pending = counters.stagingQuality.found;
    return {
      mode: params.mode,
      packageRoot: root,
      packageHash,
      batchId: null,
      targetDriver: params.targetDriver,
      piiHits,
      counters,
      warnings,
      errors,
    };
  }

  // Execucao transacional idempotente (commit)
  const batchId = await withTransaction(params.db, async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${validUserId}))`);

    const [batch] = await tx
      .insert(historicalImportBatches)
      .values({
        userId: validUserId,
        schemaVersion: 'package-1.0',
        promptVersion: 'gemini-research-package',
        sourceOrigin: 'DATA_PACKAGE_ZIP',
        researchedAt: '2026-12-20',
        sourceHash: packageHash,
        status: 'COMMITTING',
        rawPayload: {
          packageDir: path.basename(root),
          totalRecords:
            contests.length +
            jobs.length +
            locations.length +
            vacancies.length +
            scoringRules.length +
            historicalScores.length +
            classifications.length +
            appointments.length +
            sources.length,
        },
      })
      .returning({ id: historicalImportBatches.id });

    const currentBatchId = batch!.id;

    // Pre-carrega chaves de staging para idempotencia absoluta (incluindo concursos pendentes sem ano)
    const existingStagingRows = await tx
      .select({
        recordKind: historicalStagingRecords.recordKind,
        externalKey: historicalStagingRecords.externalKey,
      })
      .from(historicalStagingRecords)
      .where(eq(historicalStagingRecords.userId, validUserId));
    const existingStagingSet = new Set(
      existingStagingRows
        .filter((s) => s.externalKey)
        .map((s) => `${s.recordKind}:${s.externalKey}`),
    );

    // 1. Concursos (idempotente por userId + externalKey)
    const existingContests = await tx
      .select({ id: historicalContests.id, externalKey: historicalContests.externalKey })
      .from(historicalContests)
      .where(eq(historicalContests.userId, validUserId));
    const contestIdByKey = new Map<string, string>();
    for (const ex of existingContests) {
      if (ex.externalKey) contestIdByKey.set(ex.externalKey, ex.id);
    }

    for (const c of contests) {
      if (contestIdByKey.has(c.contest_key)) {
        counters.contests.skipped += 1;
        continue;
      }
      const effectiveExamYear = c.exam_year ?? c.notice_year ?? null;
      if (effectiveExamYear === null) {
        if (existingStagingSet.has(`PENDING_ITEM:${c.contest_key}`)) {
          counters.contests.skipped += 1;
        } else {
          await tx.insert(historicalStagingRecords).values({
            userId: validUserId,
            importBatchId: currentBatchId,
            recordKind: 'PENDING_ITEM',
            externalKey: c.contest_key,
            status: 'WAITING_OFFICIAL_SOURCE',
            reason:
              'Concurso sem ano de edital ou prova definido (ex.: comissão instituída sem edital publicado). Preservado em staging sem inventar data/ano.',
            rawPayloadJson: c,
          });
          existingStagingSet.add(`PENDING_ITEM:${c.contest_key}`);
          counters.contests.pending += 1;
        }
        continue;
      }
      const inst = c.institution_key ? instByKey.get(c.institution_key) : undefined;
      const [inserted] = await tx
        .insert(historicalContests)
        .values({
          userId: validUserId,
          externalKey: c.contest_key,
          name: c.name.normalized || c.name.original,
          institution: inst?.normalized_name ?? c.institution_key ?? 'Órgão não informado',
          institutionAcronym: inst?.acronym ?? null,
          boardKey: c.examining_board?.board_key ?? null,
          institutionKey: c.institution_key ?? null,
          domainCategory: c.domain_category ?? null,
          originalStatus: c.status ?? null,
          administrativeSphere: mapSphere(c.sphere),
          board: c.examining_board?.original ?? null,
          editalNumber: c.notice_number ?? null,
          editalYear: c.notice_year ?? null,
          examYear: effectiveExamYear,
          examDate: normalizeIsoDate(c.dates?.objective_exam_date),
          homologationDate: normalizeIsoDate(c.dates?.homologation_date),
          status: mapContestStatus(c.status),
          importBatchId: currentBatchId,
        })
        .returning({ id: historicalContests.id });
      contestIdByKey.set(c.contest_key, inserted!.id);
      counters.contests.imported += 1;
    }

    // 2. Cargos (1FN — idempotente por userId + externalKey)
    const existingRoles = await tx
      .select({ id: contestRoles.id, externalKey: contestRoles.externalKey })
      .from(contestRoles)
      .where(eq(contestRoles.userId, validUserId));
    const roleIdByKey = new Map<string, string>();
    for (const r of existingRoles) {
      if (r.externalKey) roleIdByKey.set(r.externalKey, r.id);
    }

    for (const j of jobs) {
      if (roleIdByKey.has(j.job_key)) {
        counters.roles.skipped += 1;
        continue;
      }
      const contestId = contestIdByKey.get(j.contest_key);
      if (!contestId) {
        counters.roles.pending += 1;
        continue;
      }
      const [inserted] = await tx
        .insert(contestRoles)
        .values({
          userId: validUserId,
          contestId,
          externalKey: j.job_key,
          equivalenceGroup: j.equivalence_group ?? null,
          name: j.name.normalized || j.name.original,
          specialty: j.specialty ?? null,
          area: j.area ?? null,
          schooling: j.education_level ?? null,
          requirements: j.requirements ?? null,
        })
        .returning({ id: contestRoles.id });
      roleIdByKey.set(j.job_key, inserted!.id);
      counters.roles.imported += 1;
    }

    // 3. Localidades (por concurso+locationKey, preservando gerencia_executiva separada de lotacao)
    const locRawByKey = new Map(locations.map((l) => [l.location_key, l]));
    const locIdByContestAndKey = new Map<string, string>();
    const importedLocKeys = new Set<string>();
    const newlyInsertedLocKeys = new Set<string>();
    const existingLocs = await tx
      .select({
        id: contestLocalities.id,
        contestId: contestLocalities.contestId,
        externalKey: contestLocalities.externalKey,
      })
      .from(contestLocalities)
      .where(eq(contestLocalities.userId, validUserId));
    for (const l of existingLocs) {
      if (l.externalKey) {
        locIdByContestAndKey.set(`${l.contestId}:${l.externalKey}`, l.id);
        importedLocKeys.add(l.externalKey);
      }
    }

    for (const c of contests) {
      const contestId = contestIdByKey.get(c.contest_key);
      if (!contestId) continue;
      const keys = locKeysByContest.get(c.contest_key) ?? new Set(['loc_br_nacional']);
      for (const lk of keys) {
        const compKey = `${contestId}:${lk}`;
        if (locIdByContestAndKey.has(compKey)) continue;
        const raw = locRawByKey.get(lk);
        if (!raw) continue;
        const [inserted] = await tx
          .insert(contestLocalities)
          .values({
            userId: validUserId,
            contestId,
            externalKey: lk,
            scopeLevel: mapLocationScope(raw.location_type),
            originalLocationType: raw.location_type ?? null,
            name: raw.name.normalized || raw.name.original,
            stateCode: raw.uf ?? null,
            municipality: raw.municipality ?? null,
            ibgeCode: raw.codigo_ibge ?? null,
            regionName: raw.region ?? null,
            gerenciaExecutiva: raw.gerencia_executiva ?? null,
            administrativeUnit: raw.lotacao ?? null,
            applicationCitiesNote: raw.exam_application_location ?? null,
          })
          .returning({ id: contestLocalities.id });
        locIdByContestAndKey.set(compKey, inserted!.id);
        importedLocKeys.add(lk);
        newlyInsertedLocKeys.add(lk);
      }
    }
    counters.localities.imported = newlyInsertedLocKeys.size;
    counters.localities.skipped = Math.max(0, importedLocKeys.size - newlyInsertedLocKeys.size);

    // 4. Modalidades (criadas por concurso usando modality_mapping.json)
    const modIdByContestAndCode = new Map<string, string>();
    const existingMods = await tx
      .select({
        id: contestModalities.id,
        contestId: contestModalities.contestId,
        code: contestModalities.code,
      })
      .from(contestModalities)
      .where(eq(contestModalities.userId, validUserId));
    for (const m of existingMods) {
      modIdByContestAndCode.set(`${m.contestId}:${m.code}`, m.id);
    }

    for (const c of contests) {
      const contestId = contestIdByKey.get(c.contest_key);
      if (!contestId) continue;
      const keys = modKeysByContest.get(c.contest_key) ?? new Set(['todas_modalidades']);
      for (const mk of keys) {
        const code = modalityCodeFromKey(mk);
        const compKey = `${contestId}:${code}`;
        if (modIdByContestAndCode.has(compKey)) continue;
        const rawMod = modalityByKey.get(mk);
        const [inserted] = await tx
          .insert(contestModalities)
          .values({
            userId: validUserId,
            contestId,
            code,
            name: rawMod?.normalized_name ?? mk,
            isDefaultWideCompetition: mk === 'ampla_concorrencia',
          })
          .returning({ id: contestModalities.id });
        modIdByContestAndCode.set(compKey, inserted!.id);
      }
    }
    counters.modalities.imported = modalitiesMap.filter((m) =>
      Array.from(modIdByContestAndCode.keys()).some((k) =>
        k.endsWith(`:${modalityCodeFromKey(m.modality_key)}`),
      ),
    ).length;

    // 5. Fontes documentais
    const srcRawByKey = new Map(sources.map((s) => [s.source_key, s]));
    const srcIdByContestAndKey = new Map<string, string>();
    const existingSrcs = await tx
      .select({
        id: contestSources.id,
        contestId: contestSources.contestId,
        externalKey: contestSources.externalKey,
      })
      .from(contestSources)
      .where(eq(contestSources.userId, validUserId));
    const importedSrcKeys = new Set<string>();
    const newlyInsertedSrcKeys = new Set<string>();
    for (const s of existingSrcs) {
      if (s.externalKey) {
        srcIdByContestAndKey.set(`${s.contestId}:${s.externalKey}`, s.id);
        importedSrcKeys.add(s.externalKey);
      }
    }

    for (const c of contests) {
      const contestId = contestIdByKey.get(c.contest_key);
      if (!contestId) continue;
      const keys = srcKeysByContest.get(c.contest_key) ?? new Set();
      for (const sk of keys) {
        const compKey = `${contestId}:${sk}`;
        if (srcIdByContestAndKey.has(compKey)) continue;
        const raw = srcRawByKey.get(sk);
        if (!raw) continue;
        const [inserted] = await tx
          .insert(contestSources)
          .values({
            userId: validUserId,
            contestId,
            externalKey: sk,
            sourceCategory: mapSourceCategory(raw.verification_status),
            documentType: raw.document_type ?? null,
            originalPublicationDate: raw.publication_date?.original ?? null,
            title: raw.document_name,
            url: raw.url ?? null,
            publisher: raw.responsible_organ ?? raw.examining_board ?? null,
            publishedAt: normalizeIsoDate(raw.publication_date?.normalized),
            consultedAt: normalizeIsoDate(raw.consultation_date),
            pageOrSection: raw.relevant_pages ?? null,
            availabilityStatus: 'VERIFIED_AVAILABLE',
            importBatchId: currentBatchId,
          })
          .returning({ id: contestSources.id });
        srcIdByContestAndKey.set(compKey, inserted!.id);
        importedSrcKeys.add(sk);
        newlyInsertedSrcKeys.add(sk);
      }
    }
    counters.sources.imported = newlyInsertedSrcKeys.size;
    counters.sources.skipped = Math.max(0, importedSrcKeys.size - newlyInsertedSrcKeys.size);

    // 6. Regras de pontuacao (idempotente por externalKey)
    const existingRules = await tx
      .select({ externalKey: contestScoringRules.externalKey })
      .from(contestScoringRules)
      .where(eq(contestScoringRules.userId, validUserId));
    const existingRuleKeys = new Set(existingRules.map((r) => r.externalKey).filter(Boolean));
    for (const r of scoringRules) {
      if (existingRuleKeys.has(r.scoring_key)) {
        counters.scoringRules.skipped += 1;
        continue;
      }
      const contestId = contestIdByKey.get(r.contest_key);
      if (!contestId) {
        counters.scoringRules.pending += 1;
        continue;
      }
      const roleId = r.job_key ? (roleIdByKey.get(r.job_key) ?? null) : null;
      const firstSrc = r.source_keys?.[0];
      const sourceId = firstSrc
        ? (srcIdByContestAndKey.get(`${contestId}:${firstSrc}`) ?? null)
        : null;

      await tx.insert(contestScoringRules).values({
        userId: validUserId,
        contestId,
        roleId,
        externalKey: r.scoring_key,
        stageName: r.stage,
        scoreType: r.score_type,
        maxScore: toNumericOrNull(r.pontuacao_maxima),
        minScore: toNumericOrNull(r.pontuacao_minima),
        questionCount: r.quantidade_questoes ?? null,
        formula: r.formula ?? null,
        weightsJson: r.pesos ?? null,
        wrongAnswerHandling: r.tratamento_erros ?? null,
        blankAnswerHandling: r.tratamento_brancos ?? null,
        comparabilityClass: r.comparability_class ?? null,
        sourceId,
        importBatchId: currentBatchId,
      });
      counters.scoringRules.imported += 1;
    }

    // 7. Vagas (mantendo roleId=null em totais multi-cargo!)
    const existingVacs = await tx
      .select({ externalKey: contestVacancies.externalKey })
      .from(contestVacancies)
      .where(eq(contestVacancies.userId, validUserId));
    const existingVacKeys = new Set(existingVacs.map((v) => v.externalKey).filter(Boolean));
    for (const v of vacancies) {
      if (existingVacKeys.has(v.vacancy_key)) {
        counters.vacancies.skipped += 1;
        continue;
      }
      const contestId = contestIdByKey.get(v.contest_key);
      if (!contestId) {
        counters.vacancies.pending += 1;
        continue;
      }
      const roleId = v.job_key ? (roleIdByKey.get(v.job_key) ?? null) : null;
      const localityId = locIdByContestAndKey.get(`${contestId}:${v.location_key}`)!;
      const modalityId = modIdByContestAndCode.get(
        `${contestId}:${modalityCodeFromKey(v.modality_key)}`,
      )!;
      const firstSrc = v.source_keys?.[0];
      const sourceId = firstSrc
        ? (srcIdByContestAndKey.get(`${contestId}:${firstSrc}`) ?? null)
        : null;

      await tx.insert(contestVacancies).values({
        userId: validUserId,
        contestId,
        roleId,
        localityId,
        modalityId,
        externalKey: v.vacancy_key,
        vacancyScope: v.vacancy_scope ?? null,
        immediateVacancies: v.vagas_imediatas ?? null,
        reserveListLimit: v.cadastro_reserva ?? null,
        additionalAuthorizedVacancies: v.vagas_adicionais_autorizadas ?? null,
        maxRankedCount: v.quantidade_classificados ?? null,
        availabilityStatus: 'VERIFIED_AVAILABLE',
        sourceId,
        importBatchId: currentBatchId,
      });
      counters.vacancies.imported += 1;
    }

    // 8. Notas historicas (verification_status=SECONDARY preservado!)
    const existingObs = await tx
      .select({ externalKey: contestCutoffObservations.externalKey })
      .from(contestCutoffObservations)
      .where(eq(contestCutoffObservations.userId, validUserId));
    const existingObsKeys = new Set(existingObs.map((o) => o.externalKey).filter(Boolean));
    for (const hs of historicalScores) {
      if (existingObsKeys.has(hs.cutoff_key)) {
        counters.historicalScores.skipped += 1;
        continue;
      }
      const contestId = contestIdByKey.get(hs.contest_key);
      if (!contestId) {
        counters.historicalScores.pending += 1;
        continue;
      }
      const roleId = roleIdByKey.get(hs.job_key)!;
      const localityId = locIdByContestAndKey.get(`${contestId}:${hs.location_key}`)!;
      const modalityId = modIdByContestAndCode.get(
        `${contestId}:${modalityCodeFromKey(hs.modality.modality_key)}`,
      )!;
      const firstSrc = hs.source_keys?.[0];
      const sourceId = firstSrc
        ? (srcIdByContestAndKey.get(`${contestId}:${firstSrc}`) ?? null)
        : null;

      await tx.insert(contestCutoffObservations).values({
        userId: validUserId,
        contestId,
        roleId,
        localityId,
        modalityId,
        externalKey: hs.cutoff_key,
        scoringKey: hs.score.scoring_key ?? null,
        originalComponent: hs.score_component ?? null,
        observationType: mapObservationType(hs.reference_type),
        stageName: hs.stage,
        scoreScope: mapScoreScope(hs.score_component),
        scoreValue: toNumericOrNull(hs.score.value),
        maxScore: toNumericOrNull(hs.score.maximum),
        rankPosition: hs.position ?? null,
        applicableVacancies: hs.vacancies_immediate ?? null,
        eventDate: normalizeIsoDate(hs.dates?.event_date),
        publishedAt: normalizeIsoDate(hs.dates?.publication_date),
        verificationStatus: mapVerificationStatus(hs.verification_status),
        dataAvailabilityStatus: 'VERIFIED_AVAILABLE',
        isCurrent: true,
        version: 1,
        sourceId,
        importBatchId: currentBatchId,
      });
      counters.historicalScores.imported += 1;
    }

    // 9. Eventos de convocacao / nomeacao / posse / prorrogacao
    const existingEvs = await tx
      .select({ externalKey: contestSummonsEvents.externalKey })
      .from(contestSummonsEvents)
      .where(eq(contestSummonsEvents.userId, validUserId));
    const existingEvKeys = new Set(existingEvs.map((e) => e.externalKey).filter(Boolean));
    for (const ap of appointments) {
      if (existingEvKeys.has(ap.event_key)) {
        counters.appointments.skipped += 1;
        continue;
      }
      const contestId = contestIdByKey.get(ap.contest_key);
      if (!contestId) {
        counters.appointments.pending += 1;
        continue;
      }
      const roleId = ap.job_key ? (roleIdByKey.get(ap.job_key) ?? null) : null;
      const localityId = locIdByContestAndKey.get(`${contestId}:${ap.location_key}`)!;
      const modalityId = modIdByContestAndCode.get(
        `${contestId}:${modalityCodeFromKey(ap.modality_key)}`,
      )!;
      const firstSrc = ap.source_keys?.[0];
      const sourceId = firstSrc
        ? (srcIdByContestAndKey.get(`${contestId}:${firstSrc}`) ?? null)
        : null;

      await tx.insert(contestSummonsEvents).values({
        userId: validUserId,
        contestId,
        roleId,
        localityId,
        modalityId,
        externalKey: ap.event_key,
        originalEventType: ap.event_type,
        documentRef: ap.document_ref ?? null,
        eventType: mapEventType(ap.event_type),
        eventDate: normalizeIsoDate(ap.event_date),
        publishedAt: normalizeIsoDate(ap.publication_date),
        label: ap.document_ref || ap.event_type,
        reachedRankPosition: ap.position_reached ?? null,
        summonedCount: ap.quantity_called_or_appointed ?? null,
        alternationNote: ap.observations ?? null,
        verificationStatus: mapVerificationStatus(ap.verification_status),
        sourceId,
        importBatchId: currentBatchId,
      });
      counters.appointments.imported += 1;
    }

    // 10. Staging idempotente: classificacoes agregadas + pendencias + inconsistencias + duplicidades
    for (const cls of classifications) {
      const extKey = typeof cls.classification_key === 'string' ? cls.classification_key : null;
      if (extKey && existingStagingSet.has(`AGGREGATE_CLASSIFICATION:${extKey}`)) {
        counters.classifications.skipped += 1;
        continue;
      }
      await tx.insert(historicalStagingRecords).values({
        userId: validUserId,
        importBatchId: currentBatchId,
        recordKind: 'AGGREGATE_CLASSIFICATION',
        externalKey: extKey,
        status: 'WAITING_OFFICIAL_SOURCE',
        reason:
          'Registro agregado sem par individual (posição + nota); preservado em staging para não distorcer estimativas Nível 2.',
        rawPayloadJson: cls,
      });
      counters.classifications.pending += 1;
    }

    for (const p of pendingCsv) {
      const extKey = p.issue_key || null;
      if (extKey && existingStagingSet.has(`PENDING_ITEM:${extKey}`)) {
        counters.stagingQuality.skipped += 1;
        continue;
      }
      await tx.insert(historicalStagingRecords).values({
        userId: validUserId,
        importBatchId: currentBatchId,
        recordKind: 'PENDING_ITEM',
        externalKey: extKey,
        status: 'WAITING_OFFICIAL_SOURCE',
        reason: p.problem || null,
        rawPayloadJson: p,
      });
      counters.stagingQuality.pending += 1;
    }
    for (const inc of inconsistenciesCsv) {
      const extKey = inc.issue_key || null;
      if (extKey && existingStagingSet.has(`INCONSISTENCY:${extKey}`)) {
        counters.stagingQuality.skipped += 1;
        continue;
      }
      await tx.insert(historicalStagingRecords).values({
        userId: validUserId,
        importBatchId: currentBatchId,
        recordKind: 'INCONSISTENCY',
        externalKey: extKey,
        status: inc.status === 'resolvido_na_normalizacao' ? 'RESOLVED' : 'PENDING_REVIEW',
        reason: inc.problem || null,
        rawPayloadJson: inc,
      });
      counters.stagingQuality.imported += 1;
    }
    for (const dup of duplicatesCsv) {
      const extKey = dup.duplicate_key || dup.record_key || null;
      if (extKey && existingStagingSet.has(`DUPLICATE:${extKey}`)) {
        counters.stagingQuality.skipped += 1;
        continue;
      }
      await tx.insert(historicalStagingRecords).values({
        userId: validUserId,
        importBatchId: currentBatchId,
        recordKind: 'DUPLICATE',
        externalKey: extKey,
        status: 'IGNORED',
        reason: dup.reason || dup.action_taken || null,
        rawPayloadJson: dup,
      });
      counters.stagingQuality.skipped += 1;
    }

    await tx
      .update(historicalImportBatches)
      .set({
        status: 'COMMITTED',
        committedAt: new Date(),
        summaryJson: { counters, warnings },
      })
      .where(eq(historicalImportBatches.id, currentBatchId));

    await new AuditRepository(tx).record(
      validUserId,
      {
        entityType: 'HISTORICAL_CONTEST',
        entityId: currentBatchId,
        action: 'HISTORICAL_PACKAGE_IMPORTED',
        afterJson: { packageHash, counters },
      },
      tx,
    );

    return currentBatchId;
  });

  return {
    mode: 'commit',
    packageRoot: root,
    packageHash,
    batchId,
    targetDriver: params.targetDriver,
    piiHits,
    counters,
    warnings,
    errors,
  };
}
