import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { z } from 'zod';
import { compactV2ImportSchema } from '../src/modules/imports/compact-v2-adapter';

const outputPath = resolve(process.cwd(), 'docs/contracts/exam-import-v2.schema.json');
mkdirSync(dirname(outputPath), { recursive: true });

const jsonSchema = z.toJSONSchema(compactV2ImportSchema, {
  unrepresentable: 'any',
}) as Record<string, unknown>;

jsonSchema.$id = 'https://concurso-analytics.local/contracts/exam-import-v2.schema.json';
jsonSchema.title = 'Concurso Analytics — Canonical Exam Import Contract v2.0';
jsonSchema.description =
  'Fonte unica da verdade gerada automaticamente a partir de compactV2ImportSchema (src/modules/imports/compact-v2-adapter.ts).';

writeFileSync(outputPath, `${JSON.stringify(jsonSchema, null, 2)}\n`, 'utf8');
process.stdout.write(`JSON Schema canonico exportado em: ${outputPath}\n`);
