import type { User } from 'firebase/auth';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db } from './firebase';
import {
  BLUEPRINT_LIMITS,
  GLOBAL_ADMIN_EMAIL,
  LOG_LIMITS,
  type AppLogLevel,
} from '../types/fliga';

const SENSITIVE_KEY_RE =
  /api[_-]?key|token|authorization|secret|password|cookie|base64|dataUrl/i;

export function isGlobalAdminUser(user: User | null | undefined): boolean {
  if (!user || !user.emailVerified || !user.email) return false;
  return user.email.toLowerCase() === GLOBAL_ADMIN_EMAIL.toLowerCase();
}

export function sanitizeMetadata(raw?: Record<string, unknown>): string {
  if (!raw) return '{}';
  try {
    const clean: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(raw)) {
      if (SENSITIVE_KEY_RE.test(key)) continue;
      if (typeof value === 'string') {
        clean[key] =
          value.length > 300 ? `${value.slice(0, 300)}…` : value;
      } else if (
        typeof value === 'number' ||
        typeof value === 'boolean' ||
        value === null
      ) {
        clean[key] = value;
      } else if (value !== undefined) {
        clean[key] = String(value).slice(0, 200);
      }
    }
    const serialized = JSON.stringify(clean);
    return serialized.slice(0, LOG_LIMITS.METADATA_MAX);
  } catch {
    return '{}';
  }
}

export function formatArgDate(
  date: Date | null | undefined
): string {
  if (!date || Number.isNaN(date.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('es-AR', {
      timeZone: 'America/Argentina/Buenos_Aires',
      dateStyle: 'short',
      timeStyle: 'medium',
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

export interface ClientLogInput {
  user: User | null;
  level: AppLogLevel;
  action: string;
  errorCode?: string;
  message: string;
  familyId?: string | null;
  metadata?: Record<string, unknown>;
}

/**
 * Best-effort client log writer to /appLogs.
 * Never throws and silently skips when offline or unauthenticated.
 */
export async function logClientEvent(input: ClientLogInput): Promise<void> {
  try {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return;
    }
    if (!input.user || !input.user.emailVerified) {
      return;
    }

    const action = (input.action.trim() || 'client_event').slice(
      0,
      LOG_LIMITS.ACTION_MAX
    );
    const errorCode = (input.errorCode ?? '')
      .trim()
      .slice(0, LOG_LIMITS.ERROR_CODE_MAX);
    const message = (input.message.trim() || 'Sin detalle').slice(
      0,
      LOG_LIMITS.MESSAGE_MAX
    );
    const userName = (
      input.user.displayName ||
      input.user.email?.split('@')[0] ||
      'Usuario'
    )
      .trim()
      .slice(0, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX);
    const familyId = (input.familyId ?? '').trim().slice(0, BLUEPRINT_LIMITS.ID_MAX);

    await addDoc(collection(db, 'appLogs'), {
      level: input.level,
      source: 'client',
      action,
      errorCode,
      message,
      userUid: input.user.uid,
      userName,
      familyId,
      metadata: sanitizeMetadata({
        userAgent:
          typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown',
        ...(input.metadata ?? {}),
      }),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Logging must never block or break user actions.
  }
}

export interface FamilyActivityInput {
  user: User;
  familyId: string;
  action: string;
  summary: string;
  ticketId?: string | null;
}

/**
 * Best-effort family activity writer to /families/{familyId}/activity.
 * Never throws and silently skips when offline.
 */
export async function logFamilyActivity(
  input: FamilyActivityInput
): Promise<void> {
  try {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return;
    }
    if (!input.user.emailVerified || !input.familyId) {
      return;
    }

    const actorName = (
      input.user.displayName ||
      input.user.email?.split('@')[0] ||
      'Integrante'
    )
      .trim()
      .slice(0, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX);

    await addDoc(collection(db, 'families', input.familyId, 'activity'), {
      action: (input.action.trim() || 'activity').slice(
        0,
        LOG_LIMITS.ACTIVITY_ACTION_MAX
      ),
      summary: (input.summary.trim() || 'Acción registrada').slice(
        0,
        LOG_LIMITS.ACTIVITY_SUMMARY_MAX
      ),
      actorUid: input.user.uid,
      actorName,
      ticketId: (input.ticketId ?? '').trim().slice(0, BLUEPRINT_LIMITS.ID_MAX),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Activity logging must never block or break user actions.
  }
}
