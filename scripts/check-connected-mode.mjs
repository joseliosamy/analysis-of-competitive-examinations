import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const root = fileURLToPath(new URL('../', import.meta.url));
const localEnvPath = path.join(root, '.env.local');
const fileEnv = existsSync(localEnvPath) ? parseEnv(readFileSync(localEnvPath, 'utf8')) : {};

const geminiKey = (process.env.GEMINI_API_KEY || fileEnv.GEMINI_API_KEY || '').trim();
const ocrKey = (process.env.OCR_SPACE_API_KEY || fileEnv.OCR_SPACE_API_KEY || '').trim();

process.stdout.write(
  JSON.stringify(
    {
      mode: 'local-connected-check',
      geminiConfigured: Boolean(geminiKey),
      ocrSpaceConfigured: Boolean(ocrKey),
      note: 'Nenhuma chave é exibida nem gravada em disco. Configure GEMINI_API_KEY e OCR_SPACE_API_KEY em .env.local para testes conectados.',
    },
    null,
    2,
  ) + '\n',
);

if (!geminiKey && !ocrKey) {
  process.exitCode = 0;
}
