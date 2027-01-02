import { z } from 'zod';
import { requireApiUser } from '@/server/auth/session';
import {
  AmbiguousVersionDocumentError,
  isLocalReaderEnabled,
  findLocalReading,
  loadLocalReading,
  readLocalAnswerSheet,
  LocalDocumentError,
} from '@/server/parallel-reader';
import { measureServerOp } from '@/lib/perf/measure';
import { buildExamTitleFromMetadata, gradeLocal } from '@/modules/processing/parallel-score';
import { resolveLocalRule } from '@/modules/processing/parallel-rules';

export const runtime = 'nodejs';
const limit = 10 * 1024 * 1024;
const pdf = z.instanceof(File).refine((f) => f.size > 0);
const optionalSheet = z
  .instanceof(File)
  .refine((f) => f.size > 0)
  .nullable();
const schema = z.object({
  exam: pdf,
  key: pdf,
  marks: z.string().max(6000).nullable(),
  sheet: optionalSheet,
  version: z.string().max(24).nullable().optional(),
});

function reply(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' },
  });
}

// This local preview is read-only. It creates no attempt or history entry.
export async function POST(req: Request) {
  if (!isLocalReaderEnabled()) return reply({ error: 'Indisponível neste ambiente.' }, 404);
  const auth = await requireApiUser(req.headers, { section: 'adicionar_prova' });
  if (!auth.ok) return auth.response;
  return measureServerOp('route:/api/processing-jobs/parallel', async () => {
    const contentLengthHeader = req.headers.get('content-length');
    if (contentLengthHeader !== null) {
      const bytes = Number(contentLengthHeader);
      if (!Number.isSafeInteger(bytes) || bytes <= 0 || bytes > 3 * limit + 65536)
        return reply({ error: 'Envie arquivos de até 10 MB cada.' }, 413);
    }
    try {
      const form = await req.formData();
      const rawSheet = form.get('sheet');
      const sheetFile = rawSheet instanceof File && rawSheet.size > 0 ? rawSheet : null;
      const retry = z.object({
        pair: z.string().min(1).max(160),
        marks: z.string().max(6000).nullable(),
        sheet: optionalSheet,
      });
      const rawVersion = form.get('version');
      const data = z.union([retry, schema]).safeParse({
        ...Object.fromEntries(form),
        marks: form.get('marks'),
        sheet: sheetFile,
        version: typeof rawVersion === 'string' && rawVersion.trim() ? rawVersion.trim() : null,
      });
      if (!data.success)
        return reply({ error: 'Confira os arquivos e o tamanho das respostas.' }, 400);
      const input = data.data;
      if (
        (!('pair' in input) && (input.exam.size > limit || input.key.size > limit)) ||
        (input.sheet && input.sheet.size > limit)
      ) {
        return reply({ error: 'Envie arquivos de até 10 MB cada.' }, 413);
      }
      const reading =
        'pair' in input
          ? await findLocalReading(input.pair)
          : await Promise.all([input.exam.arrayBuffer(), input.key.arrayBuffer()]).then(([a, b]) =>
              loadLocalReading(Buffer.from(a), Buffer.from(b), {
                version: input.version ?? undefined,
              }),
            );
      if (!reading) return reply({ error: 'Leitura expirada.' }, 409);
      const profile = resolveLocalRule(reading);
      const info = {
        title: buildExamTitleFromMetadata(reading, profile?.metadata),
        note: profile?.note,
        pair: reading.id,
        total: reading.answers.length,
        choices: reading.choices,
        version: reading.version,
        provisional: reading.provisional,
        catalogVerified: reading.catalogVerified,
        cached: reading.cached,
        readMs: reading.readMs,
        metadata: reading.metadata ?? profile?.metadata ?? null,
      };
      let effectiveMarks = input.marks;
      let sheetSummary:
        | {
            marks: string;
            uncertain: number[];
            doubleMarks: number[];
            deskewAngle: number;
            blurred: boolean;
            safeSeparation: boolean;
            externalCallsUsed: number;
          }
        | undefined;
      if (input.sheet) {
        const sheetBuf = Buffer.from(await input.sheet.arrayBuffer());
        const sheetRes = await readLocalAnswerSheet({
          sheet: sheetBuf,
          mimeType: input.sheet.type || 'application/octet-stream',
          total: reading.answers.length,
          choices: reading.choices,
          mode: reading.mode,
        });
        effectiveMarks = sheetRes.marks;
        sheetSummary = {
          marks: sheetRes.marks,
          uncertain: sheetRes.uncertain,
          doubleMarks: sheetRes.doubleMarks,
          deskewAngle: sheetRes.deskewAngle,
          blurred: sheetRes.blurred,
          safeSeparation: sheetRes.safeSeparation,
          externalCallsUsed: sheetRes.externalCallsUsed,
        };
      }
      if (effectiveMarks === null) return reply(info);
      try {
        const result = gradeLocal(reading, effectiveMarks, profile?.rule);
        return reply({
          ...info,
          ...result,
          ...(sheetSummary ? { sheet: sheetSummary } : {}),
          sources: profile?.sources ?? [],
        });
      } catch (error) {
        return reply(
          { error: error instanceof Error ? error.message : 'Confira suas respostas.' },
          422,
        );
      }
    } catch (error) {
      if (error instanceof AmbiguousVersionDocumentError) {
        return reply({ error: error.message, versionsRequired: error.versions }, 422);
      }
      if (error instanceof LocalDocumentError) return reply({ error: error.message }, 422);
      return reply(
        {
          error:
            'O leitor local não conseguiu conferir estes arquivos. Verifique se o extrator está instalado.',
        },
        500,
      );
    }
  });
}
