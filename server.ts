import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function getFirebaseConfig(): { projectId: string; firestoreDatabaseId: string } {
  const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
  const raw = fs.readFileSync(configPath, 'utf-8');
  const parsed = JSON.parse(raw) as {
    projectId?: string;
    firestoreDatabaseId?: string;
  };
  if (!parsed.projectId) {
    throw new Error('Missing projectId in firebase-applet-config.json');
  }
  return {
    projectId: parsed.projectId,
    firestoreDatabaseId: parsed.firestoreDatabaseId || '(default)',
  };
}

const firebaseConfig = getFirebaseConfig();
const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(adminApp);
const adminDb = getFirestore(adminApp, firebaseConfig.firestoreDatabaseId);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

const MAX_BASE64_LENGTH = 14_000_000; // ~10 MB binary file

interface ParsedItem {
  name: string;
  quantity: number;
  price: number;
}

interface ParsedReceiptResponse {
  storeName: string;
  purchaseDate: string;
  declaredTotal: number;
  readable: boolean;
  notes: string;
  items: ParsedItem[];
}

function createGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY no está configurada en el servidor.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseAndSanitizeReceipt(rawText: string): ParsedReceiptResponse {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  if (!cleaned) {
    throw new Error('El servicio de lectura no devolvió contenido.');
  }

  const parsed = JSON.parse(cleaned) as Partial<ParsedReceiptResponse>;
  const sanitizedItems: ParsedItem[] = Array.isArray(parsed.items)
    ? parsed.items
        .slice(0, 200)
        .map((item) => {
          const name = String(item?.name ?? '').trim().slice(0, 140);
          const rawQty = Number(item?.quantity);
          const rawPrice = Number(item?.price);
          return {
            name,
            quantity:
              Number.isFinite(rawQty) && rawQty > 0 && rawQty <= 1000
                ? Math.round(rawQty * 1000) / 1000
                : 1,
            price:
              Number.isFinite(rawPrice) && rawPrice >= 0 && rawPrice <= 50_000_000
                ? Math.round(rawPrice * 100) / 100
                : 0,
          };
        })
        .filter((item) => item.name.length > 0)
    : [];

  const rawTotal = Number(parsed.declaredTotal);
  const declaredTotal =
    Number.isFinite(rawTotal) && rawTotal >= 0 && rawTotal <= 100_000_000
      ? Math.round(rawTotal * 100) / 100
      : sanitizedItems.reduce((sum, i) => sum + i.price, 0);

  const storeName =
    String(parsed.storeName ?? '').trim().slice(0, 100) ||
    'Compra compartida';
  const purchaseDate = String(parsed.purchaseDate ?? '')
    .trim()
    .slice(0, 32);

  return {
    storeName,
    purchaseDate,
    declaredTotal,
    readable: Boolean(parsed.readable ?? sanitizedItems.length > 0),
    notes: String(parsed.notes ?? '').trim().slice(0, 300),
    items: sanitizedItems,
  };
}

const SYSTEM_INSTRUCTION =
  'Sos un asistente experto en lectura OCR de tickets de compra en español. Devolvés únicamente JSON válido según el esquema pedido, cuidando los separadores de miles y decimales de tickets argentinos.';

async function extractReceiptWithGemini(
  base64Data: string,
  mimeType: string
): Promise<ParsedReceiptResponse> {
  const ai = createGeminiClient();
  const isPdf = mimeType === 'application/pdf';

  const mediaBlock = isPdf
    ? {
        type: 'document' as const,
        mime_type: 'application/pdf',
        data: base64Data,
      }
    : {
        type: 'image' as const,
        mime_type: mimeType,
        data: base64Data,
      };

  const promptText = [
    'Analizá este ticket o factura de compra (comúnmente de supermercado, almacén o farmacia en Argentina/Latinoamérica).',
    'Extraé con precisión:',
    '1) storeName: nombre del comercio (ej. "Los Gemelos", "Carrefour", "Coto"). Si no se distingue, devolvé "Compra compartida".',
    '2) purchaseDate: fecha de compra en formato YYYY-MM-DD. Si no se lee, devolvé cadena vacía "".',
    '3) declaredTotal: el monto TOTAL final impreso a pagar en el ticket (número decimal usando punto, ej. 24500.5). Si usa coma decimal como "24.500,50", convertilo a 24500.5.',
    '4) items: lista de cada producto o línea cobrada (incluí descuentos explícitos solo si están restados por separado o usá el monto neto de la línea). Para cada ítem devolvé:',
    '   - name: nombre claro y limpio del producto (máximo 120 caracteres).',
    '   - quantity: cantidad numérica positiva (por defecto 1).',
    '   - price: importe TOTAL de esa línea del ticket (NO el unitario si hay múltiples unidades; debe representar lo que suma al total). No devuelvas precios negativos; si hay un descuento aplicado a un producto, restalo del precio de ese producto o indicalo en notes.',
    '5) readable: true si pudiste leer el ticket, false si está ilegible o no es un comprobante de compra.',
    '6) notes: observación corta en español si alguna parte estaba borrosa o cortada (o cadena vacía si todo se leyó bien).',
  ].join('\n');

  const schema = {
    type: 'object',
    properties: {
      storeName: { type: 'string', description: 'Nombre del comercio.' },
      purchaseDate: {
        type: 'string',
        description: 'Fecha en formato YYYY-MM-DD o cadena vacía.',
      },
      declaredTotal: {
        type: 'number',
        description: 'Monto total final impreso en el ticket.',
      },
      readable: {
        type: 'boolean',
        description: 'Indica si el comprobante fue legible.',
      },
      notes: {
        type: 'string',
        description: 'Observaciones breves sobre la lectura.',
      },
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Nombre del producto.' },
            quantity: { type: 'number', description: 'Cantidad (> 0).' },
            price: {
              type: 'number',
              description: 'Importe total de la línea (>= 0).',
            },
          },
          required: ['name', 'quantity', 'price'],
        },
      },
    },
    required: [
      'storeName',
      'purchaseDate',
      'declaredTotal',
      'readable',
      'notes',
      'items',
    ],
  };

  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: [mediaBlock, { type: 'text', text: promptText }],
        system_instruction: SYSTEM_INSTRUCTION,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema,
        },
        store: false,
      });

      const rawText = interaction.output_text?.trim() ?? '';
      return parseAndSanitizeReceipt(rawText);
    } catch (err: unknown) {
      lastError = err;
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: number }).status)
          : 0;

      // Fallback to standard generateContent if interactions API rejects the request (400/404)
      if (status === 400 || status === 404) {
        try {
          const response = await ai.models.generateContent({
            model: 'gemini-2.5-flash',
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    inlineData: {
                      mimeType,
                      data: base64Data,
                    },
                  },
                  { text: promptText },
                ],
              },
            ],
            config: {
              systemInstruction: SYSTEM_INSTRUCTION,
              responseMimeType: 'application/json',
              responseJsonSchema: schema,
            },
          });
          return parseAndSanitizeReceipt(response.text ?? '');
        } catch (fallbackErr: unknown) {
          lastError = fallbackErr;
          throw fallbackErr;
        }
      }

      const retryable = status === 429 || (status >= 500 && status < 600);
      if (!retryable || attempt === 2) {
        throw err;
      }
      await sleep(500 * Math.pow(2, attempt));
    }
  }

  throw lastError;
}

function classifyOcrError(err: unknown): { code: string; detail: string } {
  const status =
    typeof err === 'object' && err !== null && 'status' in err
      ? Number((err as { status?: number }).status)
      : 0;
  const message = err instanceof Error ? err.message : '';

  if (message.includes('GEMINI_API_KEY')) {
    return {
      code: 'MISSING_API_KEY',
      detail: 'Falta configurar GEMINI_API_KEY en el servidor.',
    };
  }
  if (message.includes('no devolvió contenido')) {
    return {
      code: 'EMPTY_OUTPUT',
      detail: 'El servicio respondió vacío.',
    };
  }
  if (err instanceof SyntaxError) {
    return {
      code: 'INVALID_JSON',
      detail: 'La respuesta del lector no vino en formato válido.',
    };
  }
  if (status === 401 || status === 403) {
    return {
      code: `AUTH_${status}`,
      detail: 'La clave o permiso del servicio de lectura fue rechazado.',
    };
  }
  if (status === 404) {
    return {
      code: 'MODEL_NOT_FOUND',
      detail: 'El modelo de lectura configurado no está disponible.',
    };
  }
  if (status === 429) {
    return {
      code: 'QUOTA_429',
      detail: 'Se alcanzó el límite de uso del servicio de lectura.',
    };
  }
  if (status >= 500 && status < 600) {
    return {
      code: `UPSTREAM_${status}`,
      detail: 'El servicio de lectura tuvo un error temporal.',
    };
  }
  if (status >= 400 && status < 500) {
    const safeDetail = sanitizeServerMessage(message).slice(0, 220);
    return {
      code: `BAD_REQUEST_${status}`,
      detail: safeDetail
        ? `La solicitud enviada al lector fue rechazada: ${safeDetail}`
        : 'La solicitud enviada al lector fue rechazada.',
    };
  }
  return {
    code: 'OCR_ERROR',
    detail: 'Podés reintentar o cargar los ítems a mano.',
  };
}

type ServerLogLevel = 'error' | 'warning' | 'info';

function sanitizeServerMessage(raw: string): string {
  return raw
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_KEY]')
    .replace(/Bearer\s+[0-9A-Za-z._-]+/gi, 'Bearer [REDACTED]')
    .replace(/([?&](?:key|apiKey|token)=)[^&\s]+/gi, '$1[REDACTED]')
    .trim()
    .slice(0, 1000);
}

function sanitizeServerMetadata(raw?: Record<string, unknown>): string {
  if (!raw) return '{}';
  try {
    const clean: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(raw)) {
      if (/api[_-]?key|token|authorization|secret|password|cookie|base64|dataUrl/i.test(key)) {
        continue;
      }
      if (typeof value === 'string') {
        clean[key] = sanitizeServerMessage(value).slice(0, 300);
      } else if (
        typeof value === 'number' ||
        typeof value === 'boolean' ||
        value === null
      ) {
        clean[key] = value;
      } else if (value !== undefined) {
        clean[key] = sanitizeServerMessage(String(value)).slice(0, 200);
      }
    }
    return JSON.stringify(clean).slice(0, 2000);
  } catch {
    return '{}';
  }
}

async function writeServerAppLog(entry: {
  level: ServerLogLevel;
  action: string;
  errorCode?: string;
  message: string;
  userUid?: string;
  userName?: string;
  familyId?: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  const safeMsg = sanitizeServerMessage(entry.message || 'Sin detalle');
  if (entry.level === 'error') {
    console.error(`[${entry.action}] Error [${entry.errorCode || 'ERROR'}]:`, safeMsg);
  } else if (entry.level === 'warning') {
    console.warn(`[${entry.action}] Warn [${entry.errorCode || 'WARN'}]:`, safeMsg);
  } else {
    console.log(`[${entry.action}] Info:`, safeMsg);
  }

  try {
    await adminDb.collection('appLogs').add({
      level: entry.level,
      source: 'server',
      action: (entry.action || 'server_event').slice(0, 100),
      errorCode: (entry.errorCode || '').slice(0, 64),
      message: safeMsg,
      userUid: (entry.userUid || '').slice(0, 128),
      userName: (entry.userName || '').slice(0, 80),
      familyId: (entry.familyId || '').slice(0, 128),
      metadata: sanitizeServerMetadata(entry.metadata),
      createdAt: FieldValue.serverTimestamp(),
    });
  } catch (logErr) {
    console.error(
      '[appLogs] Failed to persist server log:',
      logErr instanceof Error ? logErr.message : String(logErr)
    );
  }
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '20mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.post('/api/parse-receipt', async (req: Request, res: Response) => {
    const startedAt = Date.now();
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({
        error: 'Necesitás iniciar sesión con Google para analizar tickets.',
      });
      return;
    }

    const idToken = authHeader.slice('Bearer '.length).trim();
    if (!idToken) {
      res.status(401).json({
        error: 'Token de sesión inválido. Volvé a iniciar sesión.',
      });
      return;
    }

    let userUid = '';
    let userName = '';
    try {
      const decoded = await adminAuth.verifyIdToken(idToken);
      if (!decoded.email_verified) {
        void writeServerAppLog({
          level: 'warning',
          action: 'POST /api/parse-receipt',
          errorCode: 'EMAIL_NOT_VERIFIED',
          message: 'Intento de lectura OCR con correo no verificado.',
          userUid: decoded.uid,
          userName: decoded.name || decoded.email || '',
        });
        res.status(403).json({
          error: 'Tu cuenta de Google debe tener el correo verificado.',
        });
        return;
      }
      userUid = decoded.uid;
      userName = (decoded.name || decoded.email?.split('@')[0] || 'Usuario').slice(0, 80);
    } catch (authErr) {
      void writeServerAppLog({
        level: 'warning',
        action: 'POST /api/parse-receipt',
        errorCode: 'AUTH_INVALID_TOKEN',
        message: authErr instanceof Error ? authErr.message : 'Token inválido o vencido.',
      });
      res.status(401).json({
        error: 'Tu sesión venció o no es válida. Volvé a iniciar sesión.',
      });
      return;
    }

    const body = (req.body ?? {}) as {
      data?: unknown;
      mimeType?: unknown;
      fileName?: unknown;
      familyId?: unknown;
    };
    const familyId =
      typeof body.familyId === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(body.familyId)
        ? body.familyId
        : '';
    const fileName =
      typeof body.fileName === 'string' ? body.fileName.slice(0, 120) : '';
    const mimeType = body.mimeType;
    const data = body.data;

    try {
      if (typeof mimeType !== 'string' || !ALLOWED_MIME_TYPES.has(mimeType)) {
        void writeServerAppLog({
          level: 'warning',
          action: 'POST /api/parse-receipt',
          errorCode: 'INVALID_MIME',
          message: 'Formato de archivo no permitido en lectura OCR.',
          userUid,
          userName,
          familyId,
          metadata: { mimeType: String(mimeType ?? ''), fileName },
        });
        res.status(400).json({
          error:
            'Formato no permitido (RN-003). Solo se aceptan imágenes (JPG, PNG, WebP) o archivos PDF.',
        });
        return;
      }

      if (
        typeof data !== 'string' ||
        data.length < 20 ||
        data.length > MAX_BASE64_LENGTH
      ) {
        void writeServerAppLog({
          level: 'warning',
          action: 'POST /api/parse-receipt',
          errorCode: 'INVALID_FILE_SIZE',
          message: 'Archivo inválido o demasiado grande en lectura OCR.',
          userUid,
          userName,
          familyId,
          metadata: {
            mimeType,
            fileName,
            payloadLength: typeof data === 'string' ? data.length : 0,
          },
        });
        res.status(400).json({
          error:
            'El archivo del ticket es inválido o supera el tamaño máximo permitido (10 MB).',
        });
        return;
      }

      const cleanBase64 = data.includes(',') ? data.split(',')[1] : data;
      const result = await extractReceiptWithGemini(cleanBase64, mimeType);
      void writeServerAppLog({
        level: 'info',
        action: 'POST /api/parse-receipt',
        errorCode: '',
        message: result.readable
          ? `Ticket leído correctamente (${result.items.length} ítems).`
          : 'El modelo indicó que el ticket no fue legible.',
        userUid,
        userName,
        familyId,
        metadata: {
          mimeType,
          fileName,
          payloadLength: data.length,
          durationMs: Date.now() - startedAt,
          itemCount: result.items.length,
          readable: result.readable,
        },
      });
      res.json(result);
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : 'No se pudo procesar el ticket en el servidor.';
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: number }).status)
          : 0;
      const { code, detail } = classifyOcrError(err);
      await writeServerAppLog({
        level: 'error',
        action: 'POST /api/parse-receipt',
        errorCode: code,
        message,
        userUid,
        userName,
        familyId,
        metadata: {
          mimeType: typeof mimeType === 'string' ? mimeType : '',
          fileName,
          payloadLength: typeof data === 'string' ? data.length : 0,
          durationMs: Date.now() - startedAt,
          upstreamStatus: status || null,
          model: 'gemini-helium',
        },
      });
      res.status(502).json({
        code,
        error: `No pudimos leer el ticket automáticamente. ${detail} (Código: ${code})`,
      });
    }
  });

  app.get('/.well-known/assetlinks.json', (_req: Request, res: Response) => {
    const prodPath = path.resolve(
      __dirname,
      'dist',
      '.well-known',
      'assetlinks.json'
    );
    const publicPath = path.resolve(
      __dirname,
      'public',
      '.well-known',
      'assetlinks.json'
    );
    const targetPath = IS_PROD && fs.existsSync(prodPath) ? prodPath : publicPath;
    if (fs.existsSync(targetPath)) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.sendFile(targetPath);
    } else {
      res.status(404).json([]);
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir, { dotfiles: 'allow' }));
    app.get('*', (_req: Request, res: Response) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Fliga server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server error:', err);
  process.exit(1);
});
