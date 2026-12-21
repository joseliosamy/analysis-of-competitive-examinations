import { z } from 'zod';

export const HISTORICAL_CONTEST_SCHEMA_VERSION = '1.0' as const;
export const SUPPORTED_HISTORICAL_SCHEMA_VERSIONS = ['1.0'] as const;
export const HISTORICAL_MASTER_PROMPT_VERSION = '1.0.0' as const;
export const MAX_HISTORICAL_PAYLOAD_BYTES = 2 * 1024 * 1024; // 2 MB

export const ADMINISTRATIVE_SPHERES = [
  'FEDERAL',
  'STATE',
  'MUNICIPAL',
  'DISTRICT',
  'OTHER',
] as const;
export type AdministrativeSphere = (typeof ADMINISTRATIVE_SPHERES)[number];

export const CONTEST_STATUSES = [
  'OPEN',
  'IN_PROGRESS',
  'HOMOLOGATED',
  'EXTENDED',
  'EXPIRED',
  'SUSPENDED',
  'UNKNOWN',
] as const;
export type ContestStatus = (typeof CONTEST_STATUSES)[number];

export const SOURCE_CATEGORIES = [
  'OFFICIAL_DEFINITIVE',
  'OFFICIAL_PRELIMINARY',
  'OFFICIAL_RECTIFIED',
  'SECONDARY',
  'ESTIMATED',
  'PENDING_VERIFICATION',
] as const;
export type SourceCategory = (typeof SOURCE_CATEGORIES)[number];

export const VERIFICATION_STATUSES = [
  'PENDING_REVIEW',
  'OFFICIAL_VERIFIED',
  'OFFICIAL_PRELIMINARY',
  'OFFICIAL_RECTIFIED',
  'SECONDARY',
  'INCOMPLETE',
  'SUPERSEDED',
] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const DATA_AVAILABILITY_STATUSES = [
  'NOT_RESEARCHED',
  'SEARCHED_NOT_FOUND',
  'NOT_PUBLISHED',
  'DOCUMENT_INACCESSIBLE',
  'INSUFFICIENT_DOCUMENT',
  'VERIFIED_AVAILABLE',
] as const;
export type DataAvailabilityStatus = (typeof DATA_AVAILABILITY_STATUSES)[number];

export const LOCALITY_SCOPE_LEVELS = [
  'NATIONAL',
  'REGION',
  'STATE',
  'MUNICIPALITY',
  'ADMIN_REGION',
  'SPECIFIC_UNIT',
  'ASSIGNMENT_LOCALITY',
] as const;
export type LocalityScopeLevel = (typeof LOCALITY_SCOPE_LEVELS)[number];

export const OBSERVATION_TYPES = [
  'MINIMUM_PASSING_SCORE',
  'IMMEDIATE_VACANCIES_CUTOFF',
  'RESERVE_LIST_CUTOFF',
  'LAST_RANKED',
  'LAST_SUMMONED',
  'LAST_APPOINTED',
  'LAST_SWORN_IN',
  'STAGE_REFERENCE',
  'RANKED_COUNT',
  'STATE_SUMMARY_CUTOFF',
  'HISTORICAL_REFERENCE_SCORE',
] as const;
export type ObservationType = (typeof OBSERVATION_TYPES)[number];

export const SCORE_SCOPES = [
  'OBJECTIVE',
  'DISCURSIVE',
  'TITLES',
  'PRACTICAL',
  'FINAL_WEIGHTED',
  'STAGE_SCORE',
] as const;
export type ScoreScope = (typeof SCORE_SCOPES)[number];

export const SUMMONS_EVENT_TYPES = [
  'SUMMONS',
  'STAGE_SUMMONS',
  'INTEREST_CONFIRMATION',
  'APPOINTMENT',
  'SWEARING_IN',
  'WITHDRAWAL',
  'ELIMINATION',
  'RECLASSIFICATION',
  'VACANCY_EXPANSION',
  'ADDITIONAL_PROVISION',
  'VALIDITY_EXTENSION',
  'OTHER',
] as const;
export type SummonsEventType = (typeof SUMMONS_EVENT_TYPES)[number];

const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'A data deve estar no formato YYYY-MM-DD.');

const safeUrlSchema = z
  .string()
  .trim()
  .url('URL de fonte inválida.')
  .refine(
    (url) => url.startsWith('https://') || url.startsWith('http://'),
    'URL de fonte deve começar com http:// ou https://.',
  );

export const historicalSourceInputSchema = z
  .object({
    key: z.string().trim().min(1).max(60),
    source_category: z.enum(SOURCE_CATEGORIES),
    title: z.string().trim().min(2).max(240),
    url: safeUrlSchema.nullable().optional(),
    publisher: z.string().trim().max(160).nullable().optional(),
    published_at: isoDateSchema.nullable().optional(),
    consulted_at: isoDateSchema.nullable().optional(),
    page_or_section: z.string().trim().max(120).nullable().optional(),
    document_version: z.string().trim().max(80).nullable().optional(),
    extraction_notes: z.string().trim().max(1000).nullable().optional(),
    availability_status: z.enum(DATA_AVAILABILITY_STATUSES).default('VERIFIED_AVAILABLE'),
  })
  .strict();

export const historicalRoleInputSchema = z
  .object({
    key: z.string().trim().min(1).max(60),
    name: z.string().trim().min(2).max(160),
    code: z.string().trim().max(60).nullable().optional(),
    specialty: z.string().trim().max(160).nullable().optional(),
    area: z.string().trim().max(160).nullable().optional(),
    schooling: z.string().trim().max(100).nullable().optional(),
    workload: z.string().trim().max(60).nullable().optional(),
    requirements: z.string().trim().max(500).nullable().optional(),
    career: z.string().trim().max(120).nullable().optional(),
  })
  .strict();

export const historicalLocalityInputSchema = z
  .object({
    key: z.string().trim().min(1).max(60),
    scope_level: z.enum(LOCALITY_SCOPE_LEVELS).default('ASSIGNMENT_LOCALITY'),
    name: z.string().trim().min(1).max(160),
    state_code: z.string().trim().min(2).max(4).nullable().optional(),
    region_name: z.string().trim().max(100).nullable().optional(),
    administrative_unit: z.string().trim().max(160).nullable().optional(),
    application_cities_note: z.string().trim().max(500).nullable().optional(),
  })
  .strict();

export const historicalModalityInputSchema = z
  .object({
    key: z.string().trim().min(1).max(60),
    code: z.string().trim().min(1).max(32),
    name: z.string().trim().min(2).max(160),
    alternation_rules_note: z.string().trim().max(600).nullable().optional(),
    is_default_wide_competition: z.boolean().default(false),
  })
  .strict();

export const historicalVacancyInputSchema = z
  .object({
    role_key: z.string().trim().min(1).max(60),
    locality_key: z.string().trim().min(1).max(60),
    modality_key: z.string().trim().min(1).max(60),
    immediate_vacancies: z.number().int().min(0).max(1_000_000).nullable().optional(),
    reserved_vacancies: z.number().int().min(0).max(1_000_000).nullable().optional(),
    reserve_list_limit: z.number().int().min(0).max(1_000_000).nullable().optional(),
    max_ranked_count: z.number().int().min(0).max(1_000_000).nullable().optional(),
    availability_status: z.enum(DATA_AVAILABILITY_STATUSES).default('VERIFIED_AVAILABLE'),
    source_key: z.string().trim().min(1).max(60).nullable().optional(),
  })
  .strict();

export const historicalCutoffObservationInputSchema = z
  .object({
    role_key: z.string().trim().min(1).max(60),
    locality_key: z.string().trim().min(1).max(60),
    modality_key: z.string().trim().min(1).max(60),
    observation_type: z.enum(OBSERVATION_TYPES),
    stage_name: z.string().trim().min(1).max(120).default('Resultado Final'),
    score_scope: z.enum(SCORE_SCOPES).default('OBJECTIVE'),
    score_value: z.number().finite().min(-1000).max(10_000).nullable().optional(),
    max_score: z.number().finite().positive().max(10_000).nullable().optional(),
    formula_reference: z.string().trim().max(500).nullable().optional(),
    rank_position: z.number().int().positive().max(1_000_000).nullable().optional(),
    applicable_vacancies: z.number().int().min(0).max(1_000_000).nullable().optional(),
    ranked_count: z.number().int().min(0).max(1_000_000).nullable().optional(),
    event_date: isoDateSchema.nullable().optional(),
    published_at: isoDateSchema.nullable().optional(),
    verification_status: z.enum(VERIFICATION_STATUSES).default('PENDING_REVIEW'),
    data_availability_status: z.enum(DATA_AVAILABILITY_STATUSES).default('VERIFIED_AVAILABLE'),
    supersedes_previous: z.boolean().default(false),
    retification_note: z.string().trim().max(600).nullable().optional(),
    source_key: z.string().trim().min(1).max(60).nullable().optional(),
  })
  .strict();

export const historicalSummonsEventInputSchema = z
  .object({
    role_key: z.string().trim().min(1).max(60),
    locality_key: z.string().trim().min(1).max(60),
    modality_key: z.string().trim().min(1).max(60),
    event_type: z.enum(SUMMONS_EVENT_TYPES),
    event_date: isoDateSchema,
    label: z.string().trim().min(2).max(200),
    reached_rank_position: z.number().int().positive().max(1_000_000).nullable().optional(),
    reached_score: z.number().finite().min(-1000).max(10_000).nullable().optional(),
    summoned_count: z.number().int().min(0).max(1_000_000).nullable().optional(),
    additional_vacancies_count: z.number().int().min(0).max(1_000_000).nullable().optional(),
    alternation_note: z.string().trim().max(500).nullable().optional(),
    verification_status: z.enum(VERIFICATION_STATUSES).default('PENDING_REVIEW'),
    source_key: z.string().trim().min(1).max(60).nullable().optional(),
  })
  .strict();

/**
 * Cada ponto da distribuicao e estritamente anonimizado (somente posicao e nota — .strict() bloqueia qualquer PII!).
 */
export const historicalScoreDistributionPointSchema = z
  .object({
    role_key: z.string().trim().min(1).max(60),
    locality_key: z.string().trim().min(1).max(60),
    modality_key: z.string().trim().min(1).max(60),
    score_scope: z.enum(SCORE_SCOPES).default('OBJECTIVE'),
    max_score: z.number().finite().positive().max(10_000).nullable().optional(),
    rank_position: z.number().int().positive().max(1_000_000),
    score_value: z.number().finite().min(-1000).max(10_000),
    verification_status: z.enum(VERIFICATION_STATUSES).default('OFFICIAL_VERIFIED'),
    source_key: z.string().trim().min(1).max(60).nullable().optional(),
  })
  .strict();

export const historicalContestImportPayloadSchema = z
  .object({
    historical_contest_data_schema_version: z.literal(HISTORICAL_CONTEST_SCHEMA_VERSION),
    prompt_version: z.string().trim().max(40).nullable().optional(),
    researched_at: isoDateSchema.nullable().optional(),
    contest: z
      .object({
        name: z.string().trim().min(2).max(200),
        institution: z.string().trim().min(2).max(200),
        institution_acronym: z.string().trim().max(32).nullable().optional(),
        administrative_sphere: z.enum(ADMINISTRATIVE_SPHERES).default('FEDERAL'),
        board: z.string().trim().max(120).nullable().optional(),
        edital_number: z.string().trim().max(80).nullable().optional(),
        edital_year: z.number().int().min(1980).max(2100).nullable().optional(),
        exam_year: z.number().int().min(1980).max(2100),
        exam_date: isoDateSchema.nullable().optional(),
        homologation_date: isoDateSchema.nullable().optional(),
        status: z.enum(CONTEST_STATUSES).default('UNKNOWN'),
        validity_months: z.number().int().positive().max(120).nullable().optional(),
        extension_date: isoDateSchema.nullable().optional(),
        original_edital_url: safeUrlSchema.nullable().optional(),
        notes: z.string().trim().max(2000).nullable().optional(),
      })
      .strict(),
    sources: z.array(historicalSourceInputSchema).max(100).default([]),
    roles: z.array(historicalRoleInputSchema).min(1).max(100),
    localities: z.array(historicalLocalityInputSchema).min(1).max(200),
    modalities: z.array(historicalModalityInputSchema).min(1).max(30),
    vacancies: z.array(historicalVacancyInputSchema).max(500).default([]),
    cutoff_observations: z.array(historicalCutoffObservationInputSchema).max(1000).default([]),
    summons_events: z.array(historicalSummonsEventInputSchema).max(1000).default([]),
    score_distributions: z.array(historicalScoreDistributionPointSchema).max(5000).default([]),
  })
  .strict();

export type HistoricalContestImportPayload = z.infer<typeof historicalContestImportPayloadSchema>;

export interface HistoricalValidationIssue {
  severity: 'ERROR' | 'WARNING';
  code: string;
  path: string;
  message: string;
}

const FORBIDDEN_PII_KEYS = new Set([
  'cpf',
  'rg',
  'candidate_name',
  'candidateName',
  'nome_candidato',
  'inscricao',
  'registration_number',
  'registrationNumber',
  'email',
  'phone',
  'telefone',
  'birth_date',
  'data_nascimento',
]);

function scanForPiiKeys(value: unknown, pathPrefix: string, issues: HistoricalValidationIssue[]) {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    value.forEach((item, idx) => scanForPiiKeys(item, `${pathPrefix}[${idx}]`, issues));
    return;
  }
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    const fullPath = pathPrefix ? `${pathPrefix}.${key}` : key;
    if (FORBIDDEN_PII_KEYS.has(key)) {
      issues.push({
        severity: 'ERROR',
        code: 'PII_FIELD_FORBIDDEN',
        path: fullPath,
        message: `Campo com dado pessoal identificável ("${key}") não é permitido na base histórica anonimizada (LGPD §16).`,
      });
    }
    scanForPiiKeys(val, fullPath, issues);
  }
}

export function validateHistoricalContestJson(rawJsonText: string): {
  ok: boolean;
  payload: HistoricalContestImportPayload | null;
  issues: HistoricalValidationIssue[];
  summary: {
    rolesCount: number;
    localitiesCount: number;
    modalitiesCount: number;
    sourcesCount: number;
    vacanciesCount: number;
    cutoffObservationsCount: number;
    summonsEventsCount: number;
    scoreDistributionPointsCount: number;
    blockingErrorCount: number;
    warningCount: number;
  };
} {
  const issues: HistoricalValidationIssue[] = [];
  const emptySummary = {
    rolesCount: 0,
    localitiesCount: 0,
    modalitiesCount: 0,
    sourcesCount: 0,
    vacanciesCount: 0,
    cutoffObservationsCount: 0,
    summonsEventsCount: 0,
    scoreDistributionPointsCount: 0,
    blockingErrorCount: 0,
    warningCount: 0,
  };

  if (Buffer.byteLength(rawJsonText, 'utf8') > MAX_HISTORICAL_PAYLOAD_BYTES) {
    issues.push({
      severity: 'ERROR',
      code: 'PAYLOAD_TOO_LARGE',
      path: '',
      message: 'O documento JSON excede o limite máximo permitido de 2 MB.',
    });
    return {
      ok: false,
      payload: null,
      issues,
      summary: { ...emptySummary, blockingErrorCount: 1 },
    };
  }

  let rawObject: unknown;
  try {
    rawObject = JSON.parse(rawJsonText);
  } catch {
    issues.push({
      severity: 'ERROR',
      code: 'INVALID_JSON',
      path: '',
      message: 'JSON sintaticamente inválido. Verifique vírgulas, aspas e chaves.',
    });
    return {
      ok: false,
      payload: null,
      issues,
      summary: { ...emptySummary, blockingErrorCount: 1 },
    };
  }

  // Bloqueio explicito contra dados pessoais identificaveis (LGPD §16)
  scanForPiiKeys(rawObject, '', issues);

  const parsed = historicalContestImportPayloadSchema.safeParse(rawObject);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      issues.push({
        severity: 'ERROR',
        code: 'SCHEMA_VALIDATION',
        path: issue.path.join('.'),
        message: issue.message,
      });
    }
    return {
      ok: false,
      payload: null,
      issues,
      summary: {
        ...emptySummary,
        blockingErrorCount: issues.filter((i) => i.severity === 'ERROR').length,
        warningCount: issues.filter((i) => i.severity === 'WARNING').length,
      },
    };
  }

  const data = parsed.data;

  // Integridade referencial interna por key
  const sourceKeys = new Set<string>();
  const roleKeys = new Set<string>();
  const localityKeys = new Set<string>();
  const modalityKeys = new Set<string>();

  for (const s of data.sources) {
    if (sourceKeys.has(s.key)) {
      issues.push({
        severity: 'ERROR',
        code: 'DUPLICATE_KEY',
        path: `sources.${s.key}`,
        message: `Chave de fonte duplicada: "${s.key}".`,
      });
    }
    sourceKeys.add(s.key);
  }
  for (const r of data.roles) {
    if (roleKeys.has(r.key)) {
      issues.push({
        severity: 'ERROR',
        code: 'DUPLICATE_KEY',
        path: `roles.${r.key}`,
        message: `Chave de cargo duplicada: "${r.key}".`,
      });
    }
    roleKeys.add(r.key);
  }
  for (const l of data.localities) {
    if (localityKeys.has(l.key)) {
      issues.push({
        severity: 'ERROR',
        code: 'DUPLICATE_KEY',
        path: `localities.${l.key}`,
        message: `Chave de localidade duplicada: "${l.key}".`,
      });
    }
    localityKeys.add(l.key);
  }
  for (const m of data.modalities) {
    if (modalityKeys.has(m.key)) {
      issues.push({
        severity: 'ERROR',
        code: 'DUPLICATE_KEY',
        path: `modalities.${m.key}`,
        message: `Chave de modalidade duplicada: "${m.key}".`,
      });
    }
    modalityKeys.add(m.key);
  }

  function checkRefs(
    prefix: string,
    row: {
      role_key: string;
      locality_key: string;
      modality_key: string;
      source_key?: string | null;
    },
  ) {
    if (!roleKeys.has(row.role_key)) {
      issues.push({
        severity: 'ERROR',
        code: 'UNKNOWN_ROLE_KEY',
        path: `${prefix}.role_key`,
        message: `Cargo "${row.role_key}" não declarado em roles[].`,
      });
    }
    if (!localityKeys.has(row.locality_key)) {
      issues.push({
        severity: 'ERROR',
        code: 'UNKNOWN_LOCALITY_KEY',
        path: `${prefix}.locality_key`,
        message: `Localidade "${row.locality_key}" não declarada em localities[].`,
      });
    }
    if (!modalityKeys.has(row.modality_key)) {
      issues.push({
        severity: 'ERROR',
        code: 'UNKNOWN_MODALITY_KEY',
        path: `${prefix}.modality_key`,
        message: `Modalidade "${row.modality_key}" não declarada em modalities[].`,
      });
    }
    if (row.source_key && !sourceKeys.has(row.source_key)) {
      issues.push({
        severity: 'ERROR',
        code: 'UNKNOWN_SOURCE_KEY',
        path: `${prefix}.source_key`,
        message: `Fonte "${row.source_key}" não declarada em sources[].`,
      });
    }
  }

  data.vacancies.forEach((v, i) => checkRefs(`vacancies[${i}]`, v));
  data.cutoff_observations.forEach((o, i) => {
    checkRefs(`cutoff_observations[${i}]`, o);
    if (!o.source_key) {
      issues.push({
        severity: 'WARNING',
        code: 'MISSING_SOURCE_REFERENCE',
        path: `cutoff_observations[${i}].source_key`,
        message:
          'Observação histórica sem fonte documental vinculada. Recomenda-se registrar ao menos uma referência oficial ou secundária.',
      });
    }
    if (o.verification_status === 'OFFICIAL_VERIFIED' && o.source_key) {
      const src = data.sources.find((s) => s.key === o.source_key);
      if (src && src.source_category === 'SECONDARY') {
        issues.push({
          severity: 'ERROR',
          code: 'SECONDARY_SOURCE_MARKED_OFFICIAL',
          path: `cutoff_observations[${i}].verification_status`,
          message:
            'Uma fonte secundária não pode ser classificada automaticamente como OFFICIAL_VERIFIED (§4.1 / §4.3).',
        });
      }
    }
    if (
      o.score_value !== null &&
      o.score_value !== undefined &&
      o.max_score !== null &&
      o.max_score !== undefined &&
      o.score_value > o.max_score
    ) {
      issues.push({
        severity: 'ERROR',
        code: 'SCORE_EXCEEDS_MAX',
        path: `cutoff_observations[${i}].score_value`,
        message: `A nota registrada (${o.score_value}) excede a pontuação máxima (${o.max_score}).`,
      });
    }
    if (
      o.observation_type !== 'RANKED_COUNT' &&
      o.data_availability_status === 'VERIFIED_AVAILABLE' &&
      o.score_value == null &&
      o.rank_position == null
    ) {
      issues.push({
        severity: 'WARNING',
        code: 'EMPTY_VERIFIED_OBSERVATION',
        path: `cutoff_observations[${i}]`,
        message:
          'Observação marcada como VERIFIED_AVAILABLE sem nota nem posição informada. Considere ajustar data_availability_status.',
      });
    }
  });
  data.summons_events.forEach((ev, i) => {
    checkRefs(`summons_events[${i}]`, ev);
    if (!ev.source_key) {
      issues.push({
        severity: 'WARNING',
        code: 'MISSING_SOURCE_REFERENCE',
        path: `summons_events[${i}].source_key`,
        message: 'Evento de movimentação sem referência documental.',
      });
    }
  });
  data.score_distributions.forEach((pt, i) => {
    checkRefs(`score_distributions[${i}]`, pt);
  });

  if (data.sources.length === 0) {
    issues.push({
      severity: 'WARNING',
      code: 'NO_SOURCES',
      path: 'sources',
      message: 'Nenhuma fonte documental informada neste lote.',
    });
  }

  const blockingErrorCount = issues.filter((i) => i.severity === 'ERROR').length;
  const warningCount = issues.filter((i) => i.severity === 'WARNING').length;

  return {
    ok: blockingErrorCount === 0,
    payload: data,
    issues,
    summary: {
      rolesCount: data.roles.length,
      localitiesCount: data.localities.length,
      modalitiesCount: data.modalities.length,
      sourcesCount: data.sources.length,
      vacanciesCount: data.vacancies.length,
      cutoffObservationsCount: data.cutoff_observations.length,
      summonsEventsCount: data.summons_events.length,
      scoreDistributionPointsCount: data.score_distributions.length,
      blockingErrorCount,
      warningCount,
    },
  };
}
