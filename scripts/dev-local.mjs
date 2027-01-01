import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const root = fileURLToPath(new URL('../', import.meta.url));
const windows = process.platform === 'win32';
const secretsPath = path.join(root, '.env.dev-secrets.local');
const nextCli = path.join(root, 'node_modules', 'next', 'dist', 'bin', 'next');
const workerDir = path.join(root, 'services', 'extractor');

function loadSecrets() {
  if (!existsSync(secretsPath)) {
    const entries = [
      `BETTER_AUTH_SECRET=${randomBytes(32).toString('hex')}`,
      `EXTRACTOR_WORKER_SECRET=${randomBytes(32).toString('hex')}`,
    ];
    try {
      writeFileSync(secretsPath, entries.join('\n') + '\n', { mode: 0o600, flag: 'wx' });
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }

  const { BETTER_AUTH_SECRET, EXTRACTOR_WORKER_SECRET } = parseEnv(
    readFileSync(secretsPath, 'utf8'),
  );
  if (
    ![BETTER_AUTH_SECRET, EXTRACTOR_WORKER_SECRET].every((secret) => /^[\da-f]{64}$/i.test(secret))
  ) {
    throw new Error('Confira os dois segredos de 64 caracteres em .env.dev-secrets.local.');
  }
  return { BETTER_AUTH_SECRET, EXTRACTOR_WORKER_SECRET };
}

function install(command, args, message) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit' });
  if (result.status !== 0) throw new Error(message, { cause: result.error });
}

function resolveWorkerPython() {
  const venv = path.join(workerDir, '.venv');
  const executable = windows ? ['Scripts', 'python.exe'] : ['bin', 'python'];
  const workerPython = path.join(venv, ...executable);
  const pocPython = path.join(root, 'poc', '.venv', ...executable);
  for (const python of [workerPython, pocPython]) {
    if (!existsSync(python)) continue;
    const probe = spawnSync(
      python,
      ['-c', 'import uvicorn, fastapi, multipart, pdfplumber, cv2, pypdf, httpx'],
      { stdio: 'ignore' },
    );
    if (probe.status === 0) return python;
  }

  process.stdout.write('Preparando as dependências Python do extrator local.\n');
  if (!existsSync(workerPython)) {
    install(
      windows ? 'py' : 'python3.12',
      [...(windows ? ['-3.12'] : []), '-m', 'venv', venv],
      'Instale o Python 3.12 e execute o comando npm novamente.',
    );
  }
  install(
    workerPython,
    ['-m', 'pip', 'install', '-r', path.join(workerDir, 'requirements.txt')],
    'A instalação das dependências do extrator falhou. Confira a saída do pip.',
  );
  return workerPython;
}

function loadOptionalConnectedKeys() {
  const localEnvPath = path.join(root, '.env.local');
  const fileEnv = existsSync(localEnvPath) ? parseEnv(readFileSync(localEnvPath, 'utf8')) : {};
  const geminiKey = (process.env.GEMINI_API_KEY || fileEnv.GEMINI_API_KEY || '').trim();
  const geminiModel = (
    process.env.GEMINI_CLASSIFIER_MODEL ||
    fileEnv.GEMINI_CLASSIFIER_MODEL ||
    'gemini-3.5-flash-lite'
  ).trim();
  const ocrKey = (process.env.OCR_SPACE_API_KEY || fileEnv.OCR_SPACE_API_KEY || '').trim();
  return { geminiKey, geminiModel, ocrKey };
}

function run() {
  if (!existsSync(nextCli)) {
    throw new Error('Instale as dependências do projeto com npm ci (npm.cmd ci no Windows).');
  }

  const offlineMode = process.argv.includes('--offline');
  const connectedMode = !offlineMode;
  const connectedKeys = connectedMode
    ? loadOptionalConnectedKeys()
    : { geminiKey: '', geminiModel: 'gemini-3.5-flash-lite', ocrKey: '' };
  if (connectedMode) {
    process.stdout.write(
      `Modo local conectado ativo (banco PGlite e arquivos locais; Gemini=${connectedKeys.geminiKey ? 'configurado' : 'ausente'}, OCR.space=${connectedKeys.ocrKey ? 'configurado' : 'ausente'}).\n`,
    );
  } else {
    process.stdout.write(
      'Modo local offline ativo (banco PGlite e arquivos locais; sem chaves externas).\n',
    );
  }

  const secrets = loadSecrets();
  const python = resolveWorkerPython();
  const workerEnv = {
    ...process.env,
    EXTRACTOR_WORKER_SECRET: secrets.EXTRACTOR_WORKER_SECRET,
    OCR_SPACE_API_KEY: connectedMode ? connectedKeys.ocrKey : '',
    GEMINI_API_KEY: connectedMode ? connectedKeys.geminiKey : '',
    GEMINI_CLASSIFIER_MODEL: connectedKeys.geminiModel,
  };
  const webEnv = {
    ...process.env,
    ...secrets,
    NODE_ENV: 'development',
    NEXT_PUBLIC_APP_URL: 'http://localhost:3000',
    EXTRACTOR_WORKER_URL: 'http://127.0.0.1:8000',
    DATABASE_URL: '',
    DATABASE_URL_UNPOOLED: '',
    ALLOW_LOCAL_PGLITE: 'true',
    PGLITE_DATA_DIR: path.join(root, '.data', 'pglite-dev-local'),
    STORAGE_PROVIDER: 'LOCAL',
    CLASSIFIER_PROVIDER: connectedMode && connectedKeys.geminiKey ? 'gemini' : 'mock',
    GEMINI_API_KEY: connectedMode ? connectedKeys.geminiKey : '',
    GEMINI_CLASSIFIER_MODEL: connectedKeys.geminiModel,
    OCR_SPACE_API_KEY: connectedMode ? connectedKeys.ocrKey : '',
    INGESTION_API_TOKEN: '',
    NEXT_TELEMETRY_DISABLED: '1',
    VERCEL_ENV: '',
    VERCEL_URL: '',
    VERCEL_PROJECT_PRODUCTION_URL: '',
  };

  const options = { cwd: root, stdio: 'inherit', detached: !windows };
  const worker = spawn(
    python,
    ['-m', 'uvicorn', 'app:app', '--app-dir', workerDir, '--host', '127.0.0.1', '--port', '8000'],
    { ...options, env: workerEnv },
  );
  const web = spawn(
    process.execPath,
    [nextCli, 'dev', '--webpack', '--hostname', '127.0.0.1', '--port', '3000'],
    { ...options, env: webEnv },
  );

  let stopping = false;
  function stop(exitCode) {
    if (stopping) return;
    stopping = true;
    process.exitCode = exitCode;

    for (const child of [web, worker]) {
      if (!child.pid || child.exitCode !== null || child.signalCode !== null) continue;
      if (windows) {
        spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      } else {
        try {
          process.kill(-child.pid, 'SIGTERM');
        } catch (error) {
          if (error.code !== 'ESRCH') throw error;
        }
      }
    }
  }

  for (const [name, child] of [
    ['Next.js', web],
    ['Extrator', worker],
  ]) {
    child.on('error', (error) => {
      console.error(`${name}: ${error.message}`);
      stop(1);
    });
    child.on('exit', (code, signal) => {
      if (stopping) return;
      console.error(`${name} encerrou (${code ?? signal}).`);
      stop(code || 1);
    });
  }
  process.on('SIGINT', () => stop(130));
  process.on('SIGTERM', () => stop(143));
}

try {
  run();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
