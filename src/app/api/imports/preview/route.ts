import { MAX_IMPORT_PAYLOAD_BYTES } from '@/modules/imports/contract';
import { ImportError } from '@/modules/imports/errors';
import { ImportService } from '@/modules/imports/service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';
import { checkRateLimit } from '@/server/security/rate-limit';
import { handleImportApiError, importOk } from '../_helpers';

const ALLOWED_MIME_TYPES = new Set([
  'application/json',
  'text/json',
  'text/plain',
  'application/octet-stream',
  '',
]);

export async function POST(request: Request) {
  const auth = await requireApiUser(request.headers, { section: 'adicionar_prova' });
  if (!auth.ok) {
    return auth.response;
  }

  const rate = checkRateLimit(`import:preview:${auth.context.user.id}`, {
    maxRequests: 30,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return handleImportApiError(
      new ImportError(
        'RATE_LIMITED',
        429,
        `Limite de pré-visualizações excedido. Tente novamente em ${rate.retryAfterSeconds}s.`,
        { retryAfterSeconds: rate.retryAfterSeconds },
      ),
    );
  }

  try {
    const contentType = request.headers.get('content-type') ?? '';
    let rawJsonText = '';
    let inputMethod: 'FILE_UPLOAD' | 'DIRECT_PASTE' = 'DIRECT_PASTE';
    let fileName: string | null = null;

    if (contentType.includes('multipart/form-data')) {
      inputMethod = 'FILE_UPLOAD';
      const formData = await request.formData();
      const uploaded = formData.get('file');

      if (!(uploaded instanceof File)) {
        throw new ImportError(
          'VALIDATION_ERROR',
          400,
          'Nenhum arquivo .json foi enviado no campo "file".',
        );
      }

      fileName = uploaded.name || 'prova.json';
      const lowerName = fileName.toLowerCase();
      if (!lowerName.endsWith('.json') && !lowerName.endsWith('.txt')) {
        throw new ImportError(
          'UNSUPPORTED_MEDIA_TYPE',
          415,
          'Formato de arquivo não permitido. Envie apenas arquivos com extensão .json ou .txt.',
        );
      }

      if (uploaded.type && !ALLOWED_MIME_TYPES.has(uploaded.type.toLowerCase())) {
        throw new ImportError(
          'UNSUPPORTED_MEDIA_TYPE',
          415,
          `Tipo MIME não suportado para importação JSON: "${uploaded.type}".`,
        );
      }

      if (uploaded.size === 0) {
        throw new ImportError('VALIDATION_ERROR', 400, 'O arquivo enviado está vazio.');
      }

      if (uploaded.size > MAX_IMPORT_PAYLOAD_BYTES) {
        throw new ImportError(
          'PAYLOAD_TOO_LARGE',
          413,
          'O arquivo excede o limite máximo permitido de 2 MB.',
        );
      }

      const bytes = await uploaded.arrayBuffer();
      const decoder = new TextDecoder('utf-8', { fatal: true });
      try {
        rawJsonText = decoder.decode(bytes);
      } catch {
        throw new ImportError(
          'VALIDATION_ERROR',
          400,
          'Codificação inválida no arquivo enviado. Utilize arquivo UTF-8 válido.',
        );
      }
    } else if (contentType.includes('application/json')) {
      inputMethod = 'DIRECT_PASTE';
      const bodyText = await request.text();
      if (Buffer.byteLength(bodyText, 'utf8') > MAX_IMPORT_PAYLOAD_BYTES + 4096) {
        throw new ImportError(
          'PAYLOAD_TOO_LARGE',
          413,
          'O payload enviado excede o limite máximo permitido de 2 MB.',
        );
      }

      let bodyObj: unknown;
      try {
        bodyObj = JSON.parse(bodyText);
      } catch {
        throw new ImportError(
          'INVALID_JSON',
          400,
          'Corpo da requisição inválido. Envie um objeto JSON contendo "rawJson".',
        );
      }

      if (
        !bodyObj ||
        typeof bodyObj !== 'object' ||
        typeof (bodyObj as Record<string, unknown>).rawJson !== 'string'
      ) {
        throw new ImportError(
          'VALIDATION_ERROR',
          400,
          'Informe o conteúdo JSON no campo "rawJson".',
        );
      }

      rawJsonText = (bodyObj as { rawJson: string }).rawJson;
    } else {
      throw new ImportError(
        'UNSUPPORTED_MEDIA_TYPE',
        415,
        'Content-Type não suportado. Utilize multipart/form-data (.json) ou application/json.',
      );
    }

    const db = await getDb();
    const service = new ImportService(db);
    const preview = await service.previewImport(auth.context.user.id, {
      rawJsonText,
      inputMethod,
      fileName,
    });

    return importOk({ preview }, 200);
  } catch (err) {
    return handleImportApiError(err);
  }
}
