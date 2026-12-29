import {
  ALLOWED_MIME_TYPES,
  BLUEPRINT_LIMITS,
  type AllowedMimeType,
} from '../types/fliga';

export const MAX_UPLOAD_BYTES = 12 * 1024 * 1024; // 12 MB

export function isAllowedReceiptMime(mime: string): mime is AllowedMimeType {
  return (ALLOWED_MIME_TYPES as readonly string[]).includes(mime);
}

/**
 * Resolves a normalized AllowedMimeType even on mobile browsers that report
 * "image/jpg" or an empty file.type for camera photos / PDFs.
 */
export function resolveReceiptMimeType(file: File): AllowedMimeType | null {
  const raw = file.type.trim().toLowerCase();
  if (raw === 'image/jpg') return 'image/jpeg';
  if (isAllowedReceiptMime(raw)) return raw;

  const lowerName = file.name.trim().toLowerCase();
  if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) {
    return 'image/jpeg';
  }
  if (lowerName.endsWith('.png')) return 'image/png';
  if (lowerName.endsWith('.webp')) return 'image/webp';
  if (lowerName.endsWith('.pdf')) return 'application/pdf';
  return null;
}

export function validateReceiptFile(file: File): {
  error: string | null;
  mimeType: AllowedMimeType | null;
} {
  const mimeType = resolveReceiptMimeType(file);
  if (!mimeType) {
    return {
      error: 'Solo se permiten fotos (JPG, PNG, WebP) o archivos PDF (RN-003).',
      mimeType: null,
    };
  }
  if (file.size === 0) {
    return { error: 'El archivo seleccionado está vacío.', mimeType: null };
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return {
      error: 'El archivo supera los 12 MB permitidos.',
      mimeType: null,
    };
  }
  return { error: null, mimeType };
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('No se pudo leer el archivo.'));
      }
    };
    reader.onerror = () => reject(new Error('Error al leer el archivo.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('No se pudo decodificar la imagen.'));
    el.src = dataUrl;
  });
}

/**
 * Optimizes oversized mobile camera photos (e.g. 12MP) to a sharp 1600px JPEG
 * before sending to /api/parse-receipt so uploads are fast and never hit payload caps.
 */
export async function prepareReceiptForOcr(
  originalDataUrl: string,
  mimeType: AllowedMimeType
): Promise<{ dataUrl: string; mimeType: AllowedMimeType }> {
  if (mimeType === 'application/pdf') {
    return { dataUrl: originalDataUrl, mimeType };
  }

  try {
    const img = await loadImage(originalDataUrl);
    const maxDim = 1600;
    if (
      img.width <= maxDim &&
      img.height <= maxDim &&
      originalDataUrl.length <= 1_800_000
    ) {
      return { dataUrl: originalDataUrl, mimeType };
    }

    const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { dataUrl: originalDataUrl, mimeType };

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const optimized = canvas.toDataURL('image/jpeg', 0.86);
    return { dataUrl: optimized, mimeType: 'image/jpeg' };
  } catch {
    return { dataUrl: originalDataUrl, mimeType };
  }
}

/**
 * Produces a lightweight, Firestore-safe copy of the uploaded receipt so it is
 * permanently preserved inside the family without exceeding document size limits.
 */
export async function buildSavedAttachmentDataUrl(
  mimeType: AllowedMimeType,
  originalDataUrl: string
): Promise<{ dataUrl: string; mimeType: AllowedMimeType } | null> {
  const maxLen = BLUEPRINT_LIMITS.ATTACHMENT_DATA_URL_MAX - 10_000;

  if (mimeType === 'application/pdf') {
    if (originalDataUrl.length <= maxLen) {
      return { dataUrl: originalDataUrl, mimeType: 'application/pdf' };
    }
    return null;
  }

  try {
    const img = await loadImage(originalDataUrl);
    const maxDimensions = [1280, 960, 720];
    const qualities = [0.76, 0.62, 0.48];

    for (let i = 0; i < maxDimensions.length; i++) {
      const maxW = maxDimensions[i];
      const scale = Math.min(1, maxW / Math.max(img.width, img.height, 1));
      const width = Math.max(1, Math.round(img.width * scale));
      const height = Math.max(1, Math.round(img.height * scale));

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);

      const compressed = canvas.toDataURL('image/jpeg', qualities[i]);
      if (compressed.length <= maxLen) {
        return { dataUrl: compressed, mimeType: 'image/jpeg' };
      }
    }
  } catch {
    return null;
  }

  return null;
}
