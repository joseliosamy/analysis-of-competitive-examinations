'use client';

import Link from 'next/link';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  ExternalLink,
  FileText,
  Save,
  ShieldCheck,
} from 'lucide-react';
import { z } from 'zod';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

const cardSchema = z.object({
  title: z.string().optional(),
  pair: z.string().min(1),
  note: z.string().optional(),
  total: z.number().int().min(1).max(300),
  choices: z.enum(['CE', 'ABCDE', 'ABCD']),
  version: z.string(),
  provisional: z.boolean(),
  catalogVerified: z.boolean().optional(),
  cached: z.boolean().optional(),
  readMs: z.number().nonnegative().optional(),
});
const scoreSchema = cardSchema.extend({
  correct: z.number(),
  wrong: z.number(),
  blank: z.number(),
  void: z.number(),
  pending: z.number(),
  doubleMarks: z.number().optional(),
  score: z.number().nullable(),
  possible: z.number().nullable(),
  accuracy: z.number().nullable(),
  sheet: z
    .object({
      marks: z.string(),
      uncertain: z.array(z.number()),
      doubleMarks: z.array(z.number()),
      deskewAngle: z.number(),
      blurred: z.boolean(),
      safeSeparation: z.boolean(),
      externalCallsUsed: z.number(),
    })
    .optional(),
  sources: z.array(z.object({ url: z.string().url(), section: z.string() })),
});
const commitResponseSchema = z.object({
  examId: z.string().uuid(),
  alreadyCommitted: z.boolean(),
  persistMs: z.number().nonnegative(),
  backgroundScheduled: z.boolean(),
});
type CommitResponse = z.infer<typeof commitResponseSchema>;
type Score = z.infer<typeof scoreSchema>;
type CardInfo = z.infer<typeof cardSchema>;
const fmt = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 });
const nowMs = () => performance.now();

const Line = memo(function Line({
  n,
  value,
  choices,
  select,
}: {
  n: number;
  value: string;
  choices: string;
  select: (n: number, v: string) => void;
}) {
  return (
    <div
      role="group"
      aria-label={'Questão ' + n}
      className="flex items-center justify-between gap-1 border-b border-[var(--border-subtle)] py-1.5 text-sm"
    >
      <span className="min-w-6 font-medium tabular-nums">{n}</span>
      {[...choices, '-'].map((v) => (
        <button
          type="button"
          key={v}
          aria-pressed={value === v}
          aria-label={v === '-' ? 'Em branco' : v}
          onClick={() => select(n, value === v ? '?' : v)}
          className="h-9 min-w-7 flex-1 rounded-[var(--radius-sm)] border border-[var(--border-strong)] font-medium aria-pressed:border-[var(--brand-primary)] aria-pressed:bg-[var(--brand-primary-soft)] aria-pressed:text-[var(--brand-primary)] aria-pressed:underline"
        >
          {v === '-' ? '—' : v}
        </button>
      ))}
    </div>
  );
});

export default function ParallelCorrection() {
  const [pair, setPair] = useState<{ exam?: File; key?: File }>({});
  const [info, setInfo] = useState<CardInfo>();
  const [marks, setMarks] = useState('');
  const [manual, setManual] = useState(false);
  const [values, setValues] = useState<string[]>([]);
  const [result, setResult] = useState<Score>();
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState('');
  const [versionOptions, setVersionOptions] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [savedExam, setSavedExam] = useState<CommitResponse>();
  const [saveError, setSaveError] = useState('');
  const current = useRef<AbortController | null>(null);
  const cumulativeWait = useRef(0);
  const resultBox = useRef<HTMLDivElement>(null);
  const select = useCallback((n: number, v: string) => {
    setResult(undefined);
    setValues((old) => old.map((prev, i) => (i === n - 1 ? v : prev)));
  }, []);
  useEffect(() => () => current.current?.abort(), []);
  useEffect(() => {
    if (result) {
      resultBox.current?.focus({ preventScroll: true });
      resultBox.current?.scrollIntoView({ block: 'center', behavior: 'instant' });
    }
  }, [result]);

  async function send(
    exam: File,
    key: File,
    input?: string,
    sheetFile?: File,
    versionChoice?: string,
  ) {
    current.current?.abort();
    const controller = new AbortController();
    current.current = controller;
    const data = new FormData();
    const attach = () => {
      data.delete('pair');
      data.set('exam', exam);
      data.set('key', key);
      if (versionChoice) data.set('version', versionChoice);
    };
    if ((input !== undefined || sheetFile) && info) data.set('pair', info.pair);
    else attach();
    if (input !== undefined) data.set('marks', input);
    if (sheetFile) data.set('sheet', sheetFile);
    setError('');
    setSaveError('');
    setSavedExam(undefined);
    setResult(undefined);
    if (versionChoice) setVersionOptions([]);
    setBusy(true);
    setSlow(false);
    const started = nowMs();
    const timer = setTimeout(
      () => {
        if (!controller.signal.aborted) setSlow(true);
      },
      Math.max(0, 8000 - cumulativeWait.current),
    );
    try {
      const request = () =>
        fetch('/api/processing-jobs/parallel', {
          method: 'POST',
          body: data,
          signal: controller.signal,
        });
      let res = await request();
      if (res.status === 409 && data.has('pair') && !controller.signal.aborted) {
        attach();
        res = await request();
      }
      const body: unknown = await res.json();
      if (controller.signal.aborted) return;
      if (!res.ok) {
        const problem = z
          .object({ error: z.string(), versionsRequired: z.array(z.string()).optional() })
          .safeParse(body);
        if (problem.success && problem.data.versionsRequired?.length) {
          setVersionOptions(problem.data.versionsRequired);
        }
        setError(
          problem.success
            ? problem.data.error
            : 'Não foi possível conferir os dados. Verifique sua sessão.',
        );
        return;
      }
      setVersionOptions([]);
      const parsed = cardSchema.parse(body);
      setInfo(parsed);
      if (input !== undefined || sheetFile) {
        const scored = scoreSchema.parse(body);
        setResult(scored);
        if (scored.sheet) {
          setMarks(scored.sheet.marks);
          setValues([...scored.sheet.marks]);
        }
      } else {
        setValues(Array<string>(parsed.total).fill('?'));
      }
    } catch {
      if (!controller.signal.aborted)
        setError(
          'A leitura foi interrompida. Confira a conexão local e selecione os arquivos novamente.',
        );
    } finally {
      clearTimeout(timer);
      if (!controller.signal.aborted) {
        const stepMs = nowMs() - started;
        // Decision 19: accumulate system wait across steps, resetting only after final score renders
        cumulativeWait.current =
          input === undefined && !sheetFile ? cumulativeWait.current + stepMs : 0;
        setBusy(false);
        setSlow(false);
      }
    }
  }

  async function saveToHistory() {
    if (!info || !result || saving) return;
    const effectiveMarks = result.sheet?.marks ?? (manual ? values.join('') : marks);
    if (!effectiveMarks.trim()) return;
    setSaving(true);
    setSaveError('');
    try {
      const now = new Date();
      const localDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const commitReq = () =>
        fetch('/api/processing-jobs/parallel/commit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            pair: info.pair,
            marks: effectiveMarks,
            takenAt: localDate,
          }),
        });
      let res = await commitReq();
      if (res.status === 409 && pair.exam && pair.key) {
        const reload = new FormData();
        reload.set('exam', pair.exam);
        reload.set('key', pair.key);
        if (info.version) reload.set('version', info.version);
        const rehydrated = await fetch('/api/processing-jobs/parallel', {
          method: 'POST',
          body: reload,
        });
        if (rehydrated.ok) {
          res = await commitReq();
        }
      }
      const body: unknown = await res.json();
      if (!res.ok) {
        const problem = z.object({ error: z.string() }).safeParse(body);
        setSaveError(
          problem.success ? problem.data.error : 'Não foi possível salvar no histórico.',
        );
        return;
      }
      setSavedExam(commitResponseSchema.parse(body));
    } catch {
      setSaveError('Falha ao conectar com o servidor local para salvar no histórico.');
    } finally {
      setSaving(false);
    }
  }

  function change(slot: 'exam' | 'key', file?: File) {
    cumulativeWait.current = 0;
    current.current?.abort();
    const next = { ...pair, [slot]: file };
    setPair(next);
    setInfo(undefined);
    setResult(undefined);
    setError('');
    setSaveError('');
    setSavedExam(undefined);
    setVersionOptions([]);
    setBusy(false);
    setSlow(false);
    setValues([]);
    setMarks('');
    if (next.exam && next.key) void send(next.exam, next.key);
  }
  const responded = values.filter((v) => v !== '?').length;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShieldCheck size={20} aria-hidden /> Correção rápida
        </CardTitle>
        <p className="text-sm text-[var(--text-secondary)]">
          Envie o caderno e o gabarito em PDF (digitais ou escaneados). A prévia fica fora do
          histórico até você clicar em Salvar no histórico.
        </p>
      </CardHeader>
      <CardContent className="space-y-5 max-sm:pb-24">
        <div className="grid gap-4 sm:grid-cols-2">
          {(['exam', 'key'] as const).map((slot) => (
            <label className="min-w-0 space-y-2 text-sm font-medium" key={slot}>
              <span className="flex items-center gap-1">
                <FileText aria-hidden size={16} />
                {slot === 'exam' ? 'Caderno em PDF' : 'Gabarito em PDF'}
              </span>
              <Input
                type="file"
                accept="application/pdf"
                onChange={(e) => change(slot, e.target.files?.[0])}
              />
            </label>
          ))}
        </div>
        {busy && (
          <p role="status" className="flex items-center gap-2 text-sm">
            <Clock3 aria-hidden size={16} />
            {slow ? 'Está levando mais de 8 segundos. ' : ''}
            {info
              ? 'Conferindo as respostas e calculando o resultado…'
              : 'Lendo o caderno e identificando o gabarito correspondente…'}
          </p>
        )}
        {info && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (pair.exam && pair.key && !busy)
                void send(pair.exam, pair.key, manual ? values.join('') : marks);
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                {info.title ? (
                  <p className="text-sm font-semibold text-[var(--text-primary)]">{info.title}</p>
                ) : null}
                <h3 className="text-xs font-medium text-[var(--text-secondary)] tabular-nums">
                  {info.total} questões ·{' '}
                  {info.choices === 'CE' ? 'Certo ou errado' : info.choices.split('').join(' / ')}
                  {info.version ? ' · Versão ' + info.version : ''}
                </h3>
              </div>
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => {
                  setManual(!manual);
                  setError('');
                  setResult(undefined);
                }}
              >
                {manual ? 'Colar respostas' : 'Marcar no cartão'}
              </Button>
            </div>
            {info.note && <p className="text-sm text-[var(--text-secondary)]">{info.note}</p>}
            {info.provisional && (
              <Alert variant="warning">
                Este gabarito é provisório. A banca ainda pode alterar o resultado.
              </Alert>
            )}
            <label className="block space-y-1 text-sm">
              <span className="font-medium">
                Cartão de respostas em foto ou PDF (opcional — leitura local primeiro)
              </span>
              <Input
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                disabled={busy}
                onChange={(e) => {
                  const sheetFile = e.target.files?.[0];
                  if (sheetFile && pair.exam && pair.key && !busy) {
                    void send(pair.exam, pair.key, undefined, sheetFile);
                  }
                }}
              />
            </label>
            {manual ? (
              <fieldset disabled={busy} className="min-w-0">
                <legend className="mb-2 text-sm tabular-nums">
                  {responded} de {info.total} conferidas. Use o traço para deixar em branco.
                </legend>
                <div className="scroll-stable grid max-h-80 gap-x-6 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
                  {values.map((v, i) => (
                    <Line key={i} n={i + 1} choices={info.choices} value={v} select={select} />
                  ))}
                </div>
              </fieldset>
            ) : (
              <label className="block space-y-1 text-sm">
                <span className="font-medium">Suas respostas</span>
                <span className="block text-[var(--text-secondary)]">
                  Cole uma sequência ou numere as respostas. Use - para branco e ? para pendente.
                </span>
                <textarea
                  className="min-h-24 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3"
                  maxLength={6000}
                  disabled={busy}
                  value={marks}
                  onChange={(e) => {
                    setMarks(e.target.value);
                    setResult(undefined);
                    setError('');
                  }}
                  placeholder={info.choices === 'CE' ? '1 C, 2 E, 3 -' : '1 A, 2 B, 3 -'}
                />
              </label>
            )}
            <Button
              type="submit"
              loading={busy}
              loadingText="Calculando…"
              disabled={manual ? !responded : !marks.trim()}
            >
              Corrigir respostas
            </Button>
          </form>
        )}
        {error && (
          <Alert role="alert" variant="error">
            <span className="flex items-start gap-2">
              <AlertTriangle aria-hidden size={16} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </span>
          </Alert>
        )}
        {versionOptions.length > 0 && pair.exam && pair.key && (
          <div
            role="group"
            aria-label="Escolha a versão do caderno"
            className="space-y-2 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface-subtle)] p-3"
          >
            <p className="text-sm font-medium">
              O gabarito traz versões com a mesma quantidade de questões. Selecione a versão do seu
              caderno:
            </p>
            <div className="flex flex-wrap gap-2">
              {versionOptions.map((ver) => (
                <Button
                  key={ver}
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    if (pair.exam && pair.key)
                      void send(pair.exam, pair.key, undefined, undefined, ver);
                  }}
                >
                  Versão {ver}
                </Button>
              ))}
            </div>
          </div>
        )}
        {result && (
          <div
            ref={resultBox}
            tabIndex={-1}
            role="status"
            aria-live="polite"
            className="space-y-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-4"
          >
            <h3 className="flex items-center gap-2 font-semibold">
              {result.pending ? (
                <AlertTriangle aria-hidden size={18} />
              ) : (
                <CheckCircle2 aria-hidden size={18} />
              )}
              {result.pending ? 'Resultado parcial' : 'Resultado da parte objetiva'}
            </h3>
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-7">
              {Object.entries({
                Nota:
                  result.score === null
                    ? '—'
                    : fmt.format(result.score) + ' / ' + fmt.format(result.possible ?? 0),
                Aproveitamento: result.accuracy === null ? '—' : fmt.format(result.accuracy) + '%',
                Acertos: result.correct,
                Erros: result.wrong,
                'Em branco': result.blank,
                Anuladas: result.void,
                Pendentes: result.pending,
              }).map(([label, value]) => (
                <div key={label}>
                  <dt className="text-xs text-[var(--text-secondary)]">{label}</dt>
                  <dd className="font-semibold tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
            {result.pending > 0 && (
              <p className="flex items-center gap-1.5 text-sm">
                <AlertTriangle aria-hidden size={15} className="shrink-0" />
                Confira as respostas pendentes para concluir a correção.
              </p>
            )}
            {!result.sources.length && (
              <p className="flex items-center gap-1.5 text-sm">
                <Clock3 aria-hidden size={15} className="shrink-0" />A nota em pontos está pendente
                porque a regra do edital ainda não foi confirmada.
              </p>
            )}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              {result.sources.map((s) => (
                <a
                  href={s.url}
                  target="_blank"
                  rel="noreferrer"
                  key={s.url}
                  className="inline-flex items-center gap-1 text-sm text-[var(--text-primary)] underline"
                >
                  Edital · {s.section}
                  <ExternalLink aria-hidden size={13} />
                </a>
              ))}
              {!savedExam ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  loading={saving}
                  loadingText="Salvando…"
                  disabled={busy || saving}
                  onClick={() => void saveToHistory()}
                >
                  <Save aria-hidden size={15} />
                  Salvar no histórico
                </Button>
              ) : (
                <span className="inline-flex items-center gap-2 text-sm font-medium">
                  <CheckCircle2 aria-hidden size={16} />
                  {savedExam.alreadyCommitted
                    ? 'Tentativa já salva no histórico.'
                    : 'Salvo no histórico.'}
                  <Link href={`/provas/${savedExam.examId}`} className="underline">
                    Abrir prova
                  </Link>
                </span>
              )}
            </div>
            {saveError && (
              <Alert role="alert" variant="error">
                {saveError}
              </Alert>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
