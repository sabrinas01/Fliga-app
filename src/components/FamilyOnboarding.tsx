import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  ArrowRight,
  Check,
  KeyRound,
  Plus,
  Users,
} from 'lucide-react';
import {
  createFamily,
  joinFamilyByInviteCode,
  lookupFamilyInvite,
  normalizeInviteCode,
} from '../lib/fligaService';
import { BLUEPRINT_LIMITS, type FamilyInvite } from '../types/fliga';

interface FamilyOnboardingProps {
  user: User;
  initialInviteCode: string | null;
  canCancel?: boolean;
  onCancel?: () => void;
  onCompleted: (familyId: string, toastMessage: string) => void;
}

export function FamilyOnboarding({
  user,
  initialInviteCode,
  canCancel = false,
  onCancel,
  onCompleted,
}: FamilyOnboardingProps) {
  const [mode, setMode] = useState<'create' | 'join'>(
    initialInviteCode ? 'join' : 'create'
  );
  const [familyName, setFamilyName] = useState('');
  const [inviteCode, setInviteCode] = useState(initialInviteCode ?? '');
  const [invitePreview, setInvitePreview] = useState<FamilyInvite | null>(null);
  const [checkingInvite, setCheckingInvite] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!initialInviteCode) return;
    setMode('join');
    setInviteCode(initialInviteCode);
  }, [initialInviteCode]);

  useEffect(() => {
    const normalized = normalizeInviteCode(inviteCode);
    if (mode !== 'join' || normalized.length < 6) {
      setInvitePreview(null);
      return;
    }

    let cancelled = false;
    setCheckingInvite(true);
    setError(null);

    const timer = setTimeout(async () => {
      try {
        const found = await lookupFamilyInvite(normalized);
        if (!cancelled) {
          setInvitePreview(found);
        }
      } catch {
        if (!cancelled) {
          setInvitePreview(null);
        }
      } finally {
        if (!cancelled) {
          setCheckingInvite(false);
        }
      }
    }, 300);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [inviteCode, mode]);

  async function handleCreateSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = familyName.trim();
    if (!trimmed) {
      setError('Escribí un nombre para tu familia (RN-005).');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const { familyId } = await createFamily(user, trimmed);
      onCompleted(familyId, `Familia "${trimmed}" creada.`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo crear la familia.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleJoinSubmit(e: React.FormEvent) {
    e.preventDefault();
    const normalized = normalizeInviteCode(inviteCode);
    if (normalized.length < 6) {
      setError('Ingresá un código de invitación válido de al menos 6 caracteres.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const result = await joinFamilyByInviteCode(user, normalized);
      onCompleted(
        result.familyId,
        result.alreadyMember
          ? `Ya eras integrante de "${result.familyName}".`
          : `Te uniste a "${result.familyName}".`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo unir con ese código.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="max-w-xl mx-auto w-full py-6 sm:py-10 px-4">
      <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <h1 className="font-display text-2xl font-bold text-slate-900">
              {canCancel ? 'Sumar una familia' : 'Empezá con tu familia'}
            </h1>
            <p className="text-sm text-slate-600">
              Creá tu grupo familiar para invitar con un enlace o ingresá con un
              código que ya te compartieron.
            </p>
          </div>
          {canCancel && onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="min-h-[40px] px-3 py-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              Volver
            </button>
          )}
        </div>

        {/* Segmented mode selector */}
        <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl">
          <button
            type="button"
            onClick={() => {
              setMode('create');
              setError(null);
            }}
            className={`min-h-[44px] px-3 py-2 text-sm font-medium rounded-lg inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap ${
              mode === 'create'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Plus className="w-4 h-4" />
            Crear familia
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('join');
              setError(null);
            }}
            className={`min-h-[44px] px-3 py-2 text-sm font-medium rounded-lg inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap ${
              mode === 'join'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <KeyRound className="w-4 h-4" />
            Unirme con código
          </button>
        </div>

        {error && (
          <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800 flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {mode === 'create' ? (
          <form onSubmit={handleCreateSubmit} className="space-y-5">
            <div className="space-y-2">
              <label
                htmlFor="family-name-input"
                className="block text-sm font-medium text-slate-800"
              >
                Nombre de la familia
              </label>
              <input
                id="family-name-input"
                type="text"
                value={familyName}
                onChange={(e) => setFamilyName(e.target.value)}
                maxLength={BLUEPRINT_LIMITS.FAMILY_NAME_MAX}
                placeholder="Ej. Familia Gómez, Casa Mamá"
                required
                className="w-full min-h-[46px] px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-700 transition-colors"
              />
              <p className="text-xs text-slate-500">
                Al crearla vas a obtener un código y un enlace único para invitar
                al resto de tu familia.
              </p>
            </div>

            <button
              type="submit"
              disabled={submitting || !familyName.trim()}
              className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              {submitting ? 'Creando familia…' : 'Crear familia'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        ) : (
          <form onSubmit={handleJoinSubmit} className="space-y-5">
            <div className="space-y-2">
              <label
                htmlFor="invite-code-input"
                className="block text-sm font-medium text-slate-800"
              >
                Código de invitación
              </label>
              <input
                id="invite-code-input"
                type="text"
                value={inviteCode}
                onChange={(e) =>
                  setInviteCode(normalizeInviteCode(e.target.value))
                }
                maxLength={BLUEPRINT_LIMITS.INVITE_CODE_MAX}
                placeholder="Ej. K7M4P9Q2"
                required
                className="w-full min-h-[46px] px-4 py-2.5 rounded-xl border border-slate-300 bg-white font-mono uppercase tracking-widest text-base text-slate-900 placeholder:text-slate-400 placeholder:tracking-normal placeholder:font-sans focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-700 transition-colors"
              />
              <p className="text-xs text-slate-500">
                Pedile el código o el enlace de invitación a quien creó la
                familia.
              </p>
            </div>

            {checkingInvite && (
              <p className="text-xs text-slate-500">Buscando familia…</p>
            )}

            {!checkingInvite && invitePreview && (
              <div className="rounded-xl bg-blue-50 border border-blue-200 p-4 flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-blue-700 text-white flex items-center justify-center shrink-0">
                  <Users className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-blue-950 truncate">
                    {invitePreview.familyName}
                  </p>
                  <p className="text-xs text-blue-800">
                    Invitación activa lista para ingresar con tu cuenta de Google
                  </p>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || normalizeInviteCode(inviteCode).length < 6}
              className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              <Check className="w-4 h-4" />
              {submitting ? 'Uniéndote…' : 'Unirme a la familia'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
