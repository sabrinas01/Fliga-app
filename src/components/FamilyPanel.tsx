import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
} from 'firebase/firestore';
import {
  Check,
  Clock,
  Copy,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { PWAInstallButton } from './PWAInstallButton';
import { db } from '../lib/firebase';
import { rotateFamilyInviteCode } from '../lib/fligaService';
import { formatArgDate } from '../lib/logger';
import type {
  Family,
  FamilyActivityEntry,
  FamilyMember,
  FamilyMembership,
} from '../types/fliga';

interface FamilyPanelProps {
  user: User;
  activeFamily: Family;
  members: FamilyMember[];
  memberships: FamilyMembership[];
  onSelectFamily: (familyId: string) => void;
  onOpenAddFamily: () => void;
  onOpenPrivacy: () => void;
  onNotify: (msg: string) => void;
}

export function FamilyPanel({
  user,
  activeFamily,
  members,
  memberships,
  onSelectFamily,
  onOpenAddFamily,
  onOpenPrivacy,
  onNotify,
}: FamilyPanelProps) {
  const [copiedTarget, setCopiedTarget] = useState<'link' | 'code' | null>(
    null
  );
  const [rotating, setRotating] = useState(false);
  const [activity, setActivity] = useState<FamilyActivityEntry[]>([]);
  const [activityLoading, setActivityLoading] = useState(false);

  const isCreator = activeFamily.createdBy === user.uid;
  const inviteUrl = `${window.location.origin}/?invite=${activeFamily.inviteCode}`;

  useEffect(() => {
    let cancelled = false;
    async function loadActivity() {
      setActivityLoading(true);
      try {
        const q = query(
          collection(db, 'families', activeFamily.id, 'activity'),
          orderBy('createdAt', 'desc'),
          limit(30)
        );
        const snap = await getDocs(q);
        if (!cancelled) {
          setActivity(
            snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<FamilyActivityEntry, 'id'>),
            }))
          );
        }
      } catch {
        if (!cancelled) setActivity([]);
      } finally {
        if (!cancelled) setActivityLoading(false);
      }
    }
    void loadActivity();
    return () => {
      cancelled = true;
    };
  }, [activeFamily.id]);

  async function copyText(text: string, target: 'link' | 'code') {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTarget(target);
      onNotify(
        target === 'link'
          ? 'Enlace de invitación copiado.'
          : 'Código de invitación copiado.'
      );
      setTimeout(() => setCopiedTarget(null), 2000);
    } catch {
      onNotify('No se pudo copiar automáticamente. Copialo desde pantalla.');
    }
  }

  async function handleRotateCode() {
    setRotating(true);
    try {
      await rotateFamilyInviteCode(activeFamily, user);
      onNotify('Se generó un nuevo código de invitación. El anterior quedó inactivo.');
    } catch (err) {
      onNotify(
        err instanceof Error
          ? err.message
          : 'No se pudo regenerar el código.'
      );
    } finally {
      setRotating(false);
    }
  }

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            {activeFamily.name}
          </h1>
          <p className="text-sm text-slate-500">
            {members.length}{' '}
            {members.length === 1 ? 'integrante' : 'integrantes'} · Acceso
            privado por invitación con Google
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenAddFamily}
          className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          Crear o unirme a otra familia
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Invite Card (HU-005 & H3) */}
        <section className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-6 space-y-5">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold text-slate-900">
              Invitar integrantes
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Compartí este enlace o código por WhatsApp. Cada integrante entra
              con su cuenta de Google y se suma una única vez a esta familia.
            </p>
          </div>

          <div className="rounded-xl bg-[#F5F7FA] border border-slate-200/80 p-4 flex items-center justify-between gap-3">
            <div>
              <p className="text-xs text-slate-500">Código activo</p>
              <p className="font-mono text-2xl font-semibold tracking-widest text-slate-900 mt-0.5 tabular-nums">
                {activeFamily.inviteCode}
              </p>
            </div>
            <button
              type="button"
              onClick={() => copyText(activeFamily.inviteCode, 'code')}
              className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              {copiedTarget === 'code' ? (
                <>
                  <Check className="w-4 h-4 text-blue-700" />
                  Copiado
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" />
                  Copiar
                </>
              )}
            </button>
          </div>

          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() => copyText(inviteUrl, 'link')}
              className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              {copiedTarget === 'link' ? (
                <>
                  <Check className="w-4 h-4" />
                  Enlace copiado
                </>
              ) : (
                <>
                  <Link2 className="w-4 h-4" />
                  Copiar enlace de invitación
                </>
              )}
            </button>

            {isCreator && (
              <button
                type="button"
                onClick={handleRotateCode}
                disabled={rotating}
                className="w-full min-h-[44px] px-4 py-2 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 disabled:opacity-50 text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${rotating ? 'animate-spin' : ''}`}
                />
                {rotating
                  ? 'Regenerando código…'
                  : 'Invalidar código actual y generar uno nuevo'}
              </button>
            )}
          </div>
        </section>

        {/* Members List (HU-005) */}
        <section className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-slate-900">
              Integrantes
            </h2>
            <span className="text-xs text-slate-500 tabular-nums">
              {members.length} en total
            </span>
          </div>

          <ul className="divide-y divide-slate-100">
            {members.map((member) => {
              const isMe = member.uid === user.uid;
              return (
                <li
                  key={member.uid}
                  className="py-3.5 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar
                      name={member.displayName}
                      photoURL={member.photoURL}
                      size="md"
                      accent={isMe}
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 truncate">
                        {member.displayName}
                        {isMe && (
                          <span className="font-normal text-slate-500">
                            {' '}
                            (vos)
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-slate-500">
                        {member.role === 'creator'
                          ? 'Creador de la familia'
                          : 'Integrante'}
                      </p>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      {/* User's Families List (if belongs to more than one) */}
      {memberships.length > 1 && (
        <section className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
          <div className="space-y-0.5">
            <h2 className="font-display text-lg font-bold text-slate-900">
              Tus familias
            </h2>
            <p className="text-sm text-slate-500">
              Cambiá de familia cuando quieras; cada una mantiene sus tickets por
              separado.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {memberships.map((m) => {
              const active = m.familyId === activeFamily.id;
              return (
                <button
                  key={m.familyId}
                  type="button"
                  onClick={() => onSelectFamily(m.familyId)}
                  className={`min-h-[56px] p-4 rounded-xl border text-left flex items-center justify-between gap-3 transition-colors ${
                    active
                      ? 'border-blue-700 bg-blue-50/70'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Users
                      className={`w-4 h-4 shrink-0 ${
                        active ? 'text-blue-700' : 'text-slate-400'
                      }`}
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 truncate">
                        {m.familyName}
                      </p>
                      <p className="text-xs text-slate-500">
                        {active ? 'Activa ahora' : 'Cambiar a esta familia'}
                      </p>
                    </div>
                  </div>
                  {active && <Check className="w-4 h-4 text-blue-700 shrink-0" />}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Family Activity History (read-only) */}
      <section className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-slate-500" />
            <h2 className="font-display text-lg font-bold text-slate-900">
              Historial de actividad
            </h2>
          </div>
          <span className="text-xs text-slate-500 tabular-nums">
            Últimas {activity.length}
          </span>
        </div>

        {activityLoading ? (
          <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin text-blue-700" />
            Cargando historial…
          </div>
        ) : activity.length === 0 ? (
          <p className="text-sm text-slate-500">
            Todavía no hay actividad registrada en esta familia.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {activity.map((item) => (
              <li
                key={item.id}
                className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1"
              >
                <div className="min-w-0">
                  <p className="text-sm text-slate-900 break-words">
                    <span className="font-semibold">{item.actorName}</span>{' '}
                    {item.summary}
                  </p>
                </div>
                <span className="font-mono text-[11px] text-slate-500 whitespace-nowrap shrink-0">
                  {formatArgDate(item.createdAt?.toDate())}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Install App Prompt (auto-hides when already installed / TWA) */}
      <PWAInstallButton
        variant="card"
        onInstalled={() => onNotify('Fliga instalada en tu dispositivo.')}
      />

      {/* Privacy Policy Link */}
      <div className="pt-2 flex items-center justify-between text-xs text-slate-500">
        <span>Fliga · Privacidad por familia</span>
        <a
          href="/privacidad"
          onClick={(e) => {
            e.preventDefault();
            onOpenPrivacy();
          }}
          className="inline-flex items-center gap-1.5 font-medium text-slate-600 hover:text-slate-900 transition-colors"
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          Política de privacidad
        </a>
      </div>
    </div>
  );
}
