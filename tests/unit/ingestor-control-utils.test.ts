import { describe, expect, it } from 'vitest';
import {
  ALLOWED_SPIDER_KEYS as CLIENT_SPIDER_KEYS,
  classifyLogLine,
  formatDurationMs,
  formatElapsedHm,
  formatRelativeTimePtBr,
  parseMarathonProgress,
  parseOperationalSnapshot,
  parseStandbyProgress,
} from '@/components/admin/ingestor-control.utils';
import { ALLOWED_SPIDER_KEYS as SERVER_SPIDER_KEYS } from '@/modules/governance/remote-ingestor.types';

describe('ingestor-control.utils (Etapa 3)', () => {
  it('mantém paridade exata de ALLOWED_SPIDER_KEYS entre cliente e servidor', () => {
    expect([...CLIENT_SPIDER_KEYS]).toEqual([...SERVER_SPIDER_KEYS]);
  });

  it('parseOperationalSnapshot normaliza snapshot SQLite, 10 spiders e exceções', () => {
    expect(parseOperationalSnapshot(null)).toBeNull();
    expect(parseOperationalSnapshot({})).toBeNull();

    const parsed = parseOperationalSnapshot({
      summary: {
        total_exams: 14,
        by_status: { PUBLISHED: 10, NEEDS_REVIEW: 2, FAILED: 2 },
        quarantined_questions: 3,
        pending_taxonomy_suggestions: 7,
        last_published_at: '2026-12-27T18:00:00Z',
        today_requests_used: 12,
        today_tokens_estimated: 9000,
        today_circuit_open: false,
      },
      spider_health: [
        {
          spider_key: 'cebraspe',
          board: 'CEBRASPE',
          tier: 'OFFICIAL',
          status: 'ACTIVE',
          consecutive_failures: 0,
          last_success_at: '2026-12-27T17:55:00Z',
        },
        {
          spider_key: 'fcc',
          board: 'FCC',
          tier: 'OFFICIAL',
          status: 'PAUSED',
          consecutive_failures: 2,
          paused_reason: 'HTTP 403',
        },
        {
          spider_key: 'fgv',
          board: 'FGV',
          tier: 'OFFICIAL',
          status: 'DEGRADED',
          consecutive_failures: 1,
        },
      ],
      needs_review_exams: [
        {
          exam_key: 'fgv:2024:ibge',
          board: 'FGV',
          title_raw: 'IBGE 2024',
          quality_score: 72,
          quarantined_media_count: 1,
        },
      ],
      dlq_exams: [
        {
          exam_key: 'fcc:2023:trt',
          board: 'FCC',
          status: 'FAILED',
          retry_count: 2,
          error_stage: 'DOWNLOAD',
          error_message: 'Timeout',
        },
      ],
    });

    expect(parsed).not.toBeNull();
    expect(parsed?.totalExams).toBe(14);
    expect(parsed?.spiders).toHaveLength(10);
    expect(parsed?.pausedOrDegradedCount).toBe(2);
    expect(parsed?.spiders.find((s) => s.spiderKey === 'cebraspe')?.status).toBe('ACTIVE');
    expect(parsed?.spiders.find((s) => s.spiderKey === 'fcc')?.status).toBe('PAUSED');
    expect(parsed?.spiders.find((s) => s.spiderKey === 'vunesp')?.status).toBe('UNKNOWN');
    expect(parsed?.needsReviewExams).toHaveLength(1);
    expect(parsed?.dlqExams).toHaveLength(1);
  });

  it('classifica níveis de log e formata tempos relativos/duração', () => {
    expect(classifyLogLine('[worker:pc] Executando RUN_CYCLE')).toBe('worker');
    expect(classifyLogLine('Traceback (most recent call last):')).toBe('error');
    expect(classifyLogLine('WARNING: spider paused')).toBe('warn');
    expect(classifyLogLine('Golden Suite PASS')).toBe('success');
    expect(classifyLogLine('Processando página 3 de 9...')).toBe('default');

    const now = new Date('2026-12-27T18:05:00Z').getTime();
    expect(formatRelativeTimePtBr('2026-12-27T18:04:55Z', now)).toBe('agora mesmo');
    expect(formatRelativeTimePtBr('2026-12-27T18:04:20Z', now)).toBe('há 40s');
    expect(formatRelativeTimePtBr('2026-12-27T17:55:00Z', now)).toBe('há 10 min');

    expect(
      formatDurationMs('2026-12-27T18:00:00Z', '2026-12-27T18:02:05Z'),
    ).toBe('2m 05s');
    expect(formatDurationMs(null, null)).toBe('—');
  });

  it('parseMarathonProgress normaliza progresso estruturado da Maratona e formata horas', () => {
    expect(parseMarathonProgress(null)).toBeNull();
    expect(parseMarathonProgress({ command: 'RUN_CYCLE' })).toBeNull();

    const p = parseMarathonProgress({
      command: 'MARATHON_COLLECT',
      batchesCompleted: 4,
      currentBatch: 5,
      currentBoard: 'cebraspe',
      elapsedSeconds: 3600,
      remainingSeconds: 32400,
      maxDurationSeconds: 36000,
      examsProcessed: 38,
      questionsExtracted: 1850,
      emptyBatchesStreak: 0,
      freeDiskGb: 82.4,
      nextBatchInSeconds: null,
      phase: 'RUNNING_BATCH',
    });

    expect(p).not.toBeNull();
    expect(p?.progressPct).toBeCloseTo(10);
    expect(p?.currentBoard).toBe('cebraspe');
    expect(p?.examsProcessed).toBe(38);
    expect(p?.questionsExtracted).toBe(1850);
    expect(p?.freeDiskGb).toBe(82.4);
    expect(formatElapsedHm(3660)).toBe('1h 01m');
    expect(formatElapsedHm(125)).toBe('2m 05s');
    expect(formatElapsedHm(45)).toBe('45s');
  });

  it('parseOperationalSnapshot calcula contadores stand-by e parseStandbyProgress normaliza progresso', () => {
    const snap = parseOperationalSnapshot({
      summary: {
        total_exams: 23,
        by_status: {
          DOWNLOADED: 4,
          EXTRACTED: 1,
          ENRICHED: 2,
          READY_TO_PUBLISH: 3,
          PUBLISHED: 13,
        },
      },
    });
    expect(snap?.standbyDownloaded).toBe(4);
    expect(snap?.standbyInProgress).toBe(3);
    expect(snap?.standbyTotal).toBe(7);
    expect(snap?.readyToPublish).toBe(3);

    expect(parseStandbyProgress(null)).toBeNull();
    expect(parseStandbyProgress({ command: 'RUN_CYCLE' })).toBeNull();

    const sp = parseStandbyProgress({
      command: 'PROCESS_STANDBY',
      phase: 'PROCESSING',
      totalQueued: 4,
      processedCount: 2,
      readyToPublishCount: 2,
      publishedCount: 0,
      needsReviewCount: 0,
      failedCount: 0,
      currentExamKey: 'cebraspe:2026:seplag-al',
    });
    expect(sp).not.toBeNull();
    expect(sp?.progressPct).toBeCloseTo(50);
    expect(sp?.processedCount).toBe(2);
    expect(sp?.totalQueued).toBe(4);
    expect(sp?.currentExamKey).toBe('cebraspe:2026:seplag-al');
  });
});
