import { useEffect, useMemo, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';
import { FileText, Loader2, LogOut, Plus, Receipt, Users } from 'lucide-react';
import { AuthScreen } from './components/AuthScreen';
import { FamilyOnboarding } from './components/FamilyOnboarding';
import { FamilyPanel } from './components/FamilyPanel';
import { LogsPanel } from './components/LogsPanel';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PrivacyPolicy } from './components/PrivacyPolicy';
import { TicketsList } from './components/TicketsList';
import { TicketSplitter } from './components/TicketSplitter';
import { UploadTicketFlow } from './components/UploadTicketFlow';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from './lib/firebase';
import {
  ensureUserProfile,
  normalizeInviteCode,
  removeOrphanedFamilyMembership,
} from './lib/fligaService';
import { isGlobalAdminUser, logClientEvent } from './lib/logger';
import {
  BLUEPRINT_LIMITS,
  type Family,
  type FamilyMember,
  type FamilyMembership,
  type Ticket,
  type TicketDebt,
  type TicketItem,
} from './types/fliga';

type AppTab = 'tickets' | 'upload' | 'family' | 'logs';

const ACTIVE_FAMILY_STORAGE_KEY = 'fliga_active_family_id';
const PENDING_INVITE_STORAGE_KEY = 'fliga_pending_invite_code';

function extractInviteCodeFromUrl(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('invite');
    if (!raw) return null;
    const normalized = normalizeInviteCode(raw);
    return normalized.length >= 6 ? normalized : null;
  } catch {
    return null;
  }
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [pendingInviteCode, setPendingInviteCode] = useState<string | null>(
    () => {
      const fromUrl = extractInviteCodeFromUrl();
      if (fromUrl) {
        try {
          sessionStorage.setItem(PENDING_INVITE_STORAGE_KEY, fromUrl);
        } catch {
          // ignore storage errors
        }
        return fromUrl;
      }
      try {
        return sessionStorage.getItem(PENDING_INVITE_STORAGE_KEY);
      } catch {
        return null;
      }
    }
  );

  // User family memberships
  const [memberships, setMemberships] = useState<FamilyMembership[]>([]);
  const [membershipsLoaded, setMembershipsLoaded] = useState(false);

  // Active family state
  const [activeFamilyId, setActiveFamilyId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(ACTIVE_FAMILY_STORAGE_KEY);
    } catch {
      return null;
    }
  });
  const [activeFamily, setActiveFamily] = useState<Family | null>(null);
  const [members, setMembers] = useState<FamilyMember[]>([]);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [ticketsLoading, setTicketsLoading] = useState(false);

  // Active ticket, items & persisted debts
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [ticketItems, setTicketItems] = useState<TicketItem[]>([]);
  const [ticketDebts, setTicketDebts] = useState<TicketDebt[]>([]);
  const [itemsLoading, setItemsLoading] = useState(false);

  // Navigation & UI
  const [showPrivacy, setShowPrivacy] = useState<boolean>(
    () => window.location.pathname === '/privacidad'
  );
  const [tab, setTab] = useState<AppTab>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get('action') === 'upload' ? 'upload' : 'tickets';
    } catch {
      return 'tickets';
    }
  });
  const [showAddFamily, setShowAddFamily] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [fatalError, setFatalError] = useState<Error | null>(null);

  useEffect(() => {
    const onPopState = () => {
      setShowPrivacy(window.location.pathname === '/privacidad');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  function openPrivacy() {
    setShowPrivacy(true);
    try {
      if (window.location.pathname !== '/privacidad') {
        window.history.pushState({}, '', '/privacidad');
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      // ignore history errors
    }
  }

  function closePrivacy() {
    setShowPrivacy(false);
    try {
      if (window.location.pathname === '/privacidad') {
        window.history.pushState({}, '', '/');
      }
    } catch {
      // ignore history errors
    }
  }

  function navigateTab(nextTab: AppTab) {
    setSelectedTicketId(null);
    setShowAddFamily(false);
    setTab(nextTab);
    try {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      // ignore
    }
  }

  if (fatalError) {
    throw fatalError;
  }

  function showToast(message: string) {
    setToast(message);
  }

  function reportSnapshotError(
    error: unknown,
    operationType: OperationType,
    path: string
  ) {
    try {
      handleFirestoreError(error, operationType, path);
    } catch (wrapped) {
      setFatalError(
        wrapped instanceof Error ? wrapped : new Error(String(wrapped))
      );
    }
  }

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  // 1. Subscribe to Firebase Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        void ensureUserProfile(nextUser).catch((err) => {
          console.error('Could not sync user profile:', err);
        });
      } else {
        setMemberships([]);
        setMembershipsLoaded(false);
        setActiveFamily(null);
        setMembers([]);
        setTickets([]);
        setSelectedTicketId(null);
        setTicketItems([]);
      }
    });
    return unsub;
  }, []);

  // 1b. Capture unexpected runtime errors for global diagnostics (best-effort)
  useEffect(() => {
    if (!user) return;
    const onError = (event: ErrorEvent) => {
      void logClientEvent({
        user,
        level: 'error',
        action: 'window_error',
        errorCode: 'UNCAUGHT_ERROR',
        message: event.message || 'Error inesperado en el navegador.',
        familyId: activeFamilyId,
        metadata: {
          filename: event.filename || '',
          lineno: event.lineno || 0,
        },
      });
    };
    const onRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason;
      const msg =
        reason instanceof Error ? reason.message : String(reason ?? 'Promise rejection');
      void logClientEvent({
        user,
        level: 'error',
        action: 'unhandled_rejection',
        errorCode: 'UNHANDLED_REJECTION',
        message: msg,
        familyId: activeFamilyId,
      });
    };
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, [user, activeFamilyId]);

  // 2. Subscribe to user's private family memberships index
  const uid = user?.uid ?? null;
  useEffect(() => {
    if (!authReady || !uid) return;
    setMembershipsLoaded(false);
    const path = `users/${uid}/familyMemberships`;
    const q = query(collection(db, path), limit(30));

    const unsub = onSnapshot(
      q,
      { includeMetadataChanges: true },
      (snap) => {
        // Ignore uncommitted local writes (hasPendingWrites) so we never attach
        // family listeners before createFamily/joinFamily commits on the server.
        const list: FamilyMembership[] = snap.docs
          .filter((d) => !d.metadata.hasPendingWrites)
          .map((d) => d.data() as FamilyMembership);
        setMemberships(list);
        setMembershipsLoaded(true);

        if (list.length > 0) {
          setActiveFamilyId((current) => {
            if (current && list.some((m) => m.familyId === current)) {
              return current;
            }
            const firstId = list[0].familyId;
            try {
              localStorage.setItem(ACTIVE_FAMILY_STORAGE_KEY, firstId);
            } catch {
              // ignore
            }
            return firstId;
          });
        } else {
          setActiveFamilyId(null);
          try {
            localStorage.removeItem(ACTIVE_FAMILY_STORAGE_KEY);
          } catch {
            // ignore
          }
        }
      },
      (error) => {
        reportSnapshotError(error, OperationType.LIST, path);
      }
    );

    return unsub;
  }, [authReady, uid]);

  const verifiedActiveFamilyId = useMemo(() => {
    if (!membershipsLoaded || !activeFamilyId) return null;
    return memberships.some((m) => m.familyId === activeFamilyId)
      ? activeFamilyId
      : null;
  }, [membershipsLoaded, memberships, activeFamilyId]);

  // 3. Subscribe to active family doc, members, and tickets (only when membership is verified)
  useEffect(() => {
    if (!authReady || !uid || !verifiedActiveFamilyId) {
      setActiveFamily(null);
      setMembers([]);
      setTickets([]);
      return;
    }

    let handlingStaleMembership = false;
    let unsubFamily: () => void = () => {};
    let unsubMembers: () => void = () => {};
    let unsubTickets: () => void = () => {};

    const handleFamilySnapshotError = (
      error: unknown,
      operationType: OperationType,
      path: string
    ) => {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code)
          : '';
      const message = error instanceof Error ? error.message : String(error);
      const isPermissionDenied =
        code === 'permission-denied' ||
        message.includes('Missing or insufficient permissions');

      if (isPermissionDenied) {
        if (handlingStaleMembership) return;
        handlingStaleMembership = true;
        unsubFamily();
        unsubMembers();
        unsubTickets();
        setActiveFamily(null);
        setMembers([]);
        setTickets([]);
        setTicketsLoading(false);
        setSelectedTicketId(null);
        setActiveFamilyId(null);
        try {
          localStorage.removeItem(ACTIVE_FAMILY_STORAGE_KEY);
        } catch {
          // ignore
        }
        void removeOrphanedFamilyMembership(uid, verifiedActiveFamilyId);
        showToast('Esa familia ya no está disponible. Elegí o creá una familia.');
        return;
      }

      reportSnapshotError(error, operationType, path);
    };

    const famPath = `families/${verifiedActiveFamilyId}`;
    unsubFamily = onSnapshot(
      doc(db, famPath),
      (snap) => {
        if (snap.exists()) {
          setActiveFamily({
            id: snap.id,
            ...(snap.data() as Omit<Family, 'id'>),
          });
        } else {
          setActiveFamily(null);
        }
      },
      (error) => {
        handleFamilySnapshotError(error, OperationType.GET, famPath);
      }
    );

    const membersPath = `families/${verifiedActiveFamilyId}/members`;
    unsubMembers = onSnapshot(
      query(collection(db, membersPath), limit(30)),
      (snap) => {
        const list: FamilyMember[] = snap.docs.map(
          (d) => d.data() as FamilyMember
        );
        list.sort((a, b) => a.displayName.localeCompare(b.displayName, 'es'));
        setMembers(list);
      },
      (error) => {
        handleFamilySnapshotError(error, OperationType.LIST, membersPath);
      }
    );

    setTicketsLoading(true);
    const ticketsPath = `families/${verifiedActiveFamilyId}/tickets`;
    unsubTickets = onSnapshot(
      query(
        collection(db, ticketsPath),
        orderBy('createdAt', 'desc'),
        limit(50)
      ),
      (snap) => {
        const list: Ticket[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Ticket, 'id'>),
        }));
        setTickets(list);
        setTicketsLoading(false);
      },
      (error) => {
        setTicketsLoading(false);
        handleFamilySnapshotError(error, OperationType.LIST, ticketsPath);
      }
    );

    return () => {
      unsubFamily();
      unsubMembers();
      unsubTickets();
    };
  }, [authReady, uid, verifiedActiveFamilyId]);

  // 4. Subscribe to selected ticket line items and persisted real-time debts
  useEffect(() => {
    if (!authReady || !uid || !verifiedActiveFamilyId || !selectedTicketId) {
      setTicketItems([]);
      setTicketDebts([]);
      return;
    }

    setItemsLoading(true);
    const itemsPath = `families/${verifiedActiveFamilyId}/tickets/${selectedTicketId}/items`;
    const unsubItems = onSnapshot(
      query(
        collection(db, itemsPath),
        orderBy('orderIndex', 'asc'),
        limit(BLUEPRINT_LIMITS.TICKET_ITEMS_MAX)
      ),
      (snap) => {
        const list: TicketItem[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<TicketItem, 'id'>),
        }));
        setTicketItems(list);
        setItemsLoading(false);
      },
      (error) => {
        setItemsLoading(false);
        reportSnapshotError(error, OperationType.LIST, itemsPath);
      }
    );

    const debtsPath = `families/${verifiedActiveFamilyId}/tickets/${selectedTicketId}/debts`;
    const unsubDebts = onSnapshot(
      query(collection(db, debtsPath), limit(30)),
      (snap) => {
        const list: TicketDebt[] = snap.docs.map(
          (d) => d.data() as TicketDebt
        );
        setTicketDebts(list);
      },
      (error) => {
        reportSnapshotError(error, OperationType.LIST, debtsPath);
      }
    );

    return () => {
      unsubItems();
      unsubDebts();
    };
  }, [authReady, uid, verifiedActiveFamilyId, selectedTicketId]);

  const selectedTicket = useMemo(
    () => tickets.find((t) => t.id === selectedTicketId) ?? null,
    [tickets, selectedTicketId]
  );

  function selectFamily(familyId: string) {
    setActiveFamilyId(familyId);
    setSelectedTicketId(null);
    setTab('tickets');
    try {
      localStorage.setItem(ACTIVE_FAMILY_STORAGE_KEY, familyId);
    } catch {
      // ignore
    }
  }

  function clearPendingInvite() {
    setPendingInviteCode(null);
    try {
      sessionStorage.removeItem(PENDING_INVITE_STORAGE_KEY);
      if (window.location.search.includes('invite=')) {
        const cleanUrl = `${window.location.origin}${window.location.pathname}`;
        window.history.replaceState({}, '', cleanUrl);
      }
    } catch {
      // ignore
    }
  }

  async function handleGoogleSignIn() {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      console.error('Google Sign-In failed:', err);
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      let msg = 'No pudimos iniciar sesión con Google. Volvé a intentarlo.';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        msg = 'Cerraste la ventana de Google antes de terminar.';
      } else if (code === 'auth/popup-blocked') {
        msg =
          'El navegador bloqueó la ventana de Google. Permití las ventanas emergentes para este sitio e intentá de nuevo.';
      } else if (code === 'auth/unauthorized-domain') {
        msg =
          'Este dominio todavía no está autorizado en Firebase Auth. Agregalo en Authentication → Settings → Authorized domains.';
      } else if (code === 'auth/operation-not-allowed') {
        msg =
          'El inicio de sesión con Google no está habilitado en este proyecto de Firebase.';
      } else if (code === 'auth/network-request-failed') {
        msg = 'No pudimos conectar con Google. Revisá tu conexión a internet.';
      }
      setAuthError(msg);
    } finally {
      setSigningIn(false);
    }
  }

  async function handleSignOut() {
    try {
      await signOut(auth);
      setSelectedTicketId(null);
      setShowAddFamily(false);
      setActiveFamilyId(null);
      setTab('tickets');
      try {
        localStorage.removeItem(ACTIVE_FAMILY_STORAGE_KEY);
      } catch {
        // ignore
      }
    } catch {
      showToast('No se pudo cerrar sesión.');
    }
  }

  if (showPrivacy) {
    return (
      <>
        <PrivacyPolicy onBack={closePrivacy} />
        <OfflineIndicator />
      </>
    );
  }

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F5F7FA] flex items-center justify-center">
        <div className="flex items-center gap-2.5 text-sm text-slate-600">
          <Loader2 className="w-5 h-5 animate-spin text-blue-700" />
          Cargando Fliga…
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <AuthScreen
          pendingInviteCode={pendingInviteCode}
          loading={signingIn}
          error={authError}
          onSignIn={handleGoogleSignIn}
          onOpenPrivacy={openPrivacy}
        />
        <OfflineIndicator />
      </>
    );
  }

  const mustOnboard =
    membershipsLoaded && (memberships.length === 0 || Boolean(pendingInviteCode));
  const showOnboardingScreen = mustOnboard || showAddFamily;
  const isAdmin = isGlobalAdminUser(user);

  return (
    <div className="min-h-screen bg-[#F5F7FA] flex flex-col">
      {/* Top Bar — Strict 3-Zone Contract on Desktop, Compact 48px on Mobile */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200/80">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-12 sm:h-15 flex items-center justify-between gap-8">
          {/* Zone 1: Single text wordmark */}
          <button
            type="button"
            onClick={() => {
              setSelectedTicketId(null);
              setShowAddFamily(false);
              setTab('tickets');
            }}
            className="font-display text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Fliga
          </button>

          {/* Zone 2: Concise single-line navigation links (Desktop) */}
          {!showOnboardingScreen && activeFamily && (
            <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
              <button
                type="button"
                onClick={() => {
                  setSelectedTicketId(null);
                  setTab('tickets');
                }}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 ${
                  tab === 'tickets'
                    ? 'text-blue-700 font-semibold'
                    : 'hover:text-slate-900'
                }`}
              >
                Tickets
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedTicketId(null);
                  setTab('family');
                }}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 ${
                  tab === 'family'
                    ? 'text-blue-700 font-semibold'
                    : 'hover:text-slate-900'
                }`}
              >
                Familia
              </button>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedTicketId(null);
                    setTab('logs');
                  }}
                  className={`py-1 transition-colors whitespace-nowrap shrink-0 ${
                    tab === 'logs'
                      ? 'text-blue-700 font-semibold'
                      : 'hover:text-slate-900'
                  }`}
                >
                  Logs
                </button>
              )}
              <button
                type="button"
                onClick={handleSignOut}
                className="py-1 text-slate-500 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
              >
                Salir
              </button>
            </nav>
          )}

          {/* Zone 3: 1 Primary Contextual Action */}
          <div className="flex items-center shrink-0">
            {!showOnboardingScreen && activeFamily ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedTicketId(null);
                    setTab('upload');
                  }}
                  className="hidden md:inline-flex min-h-[40px] px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium items-center gap-2 transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  Cargar ticket
                </button>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTicketId(null);
                      setTab('logs');
                    }}
                    className={`md:hidden min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center transition-colors ${
                      tab === 'logs'
                        ? 'text-blue-700 bg-blue-50'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                    aria-label="Logs"
                  >
                    <FileText className="w-5 h-5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="md:hidden min-h-[44px] min-w-[44px] rounded-xl text-slate-600 hover:text-slate-900 flex items-center justify-center"
                  aria-label="Cerrar sesión"
                >
                  <LogOut className="w-5 h-5" />
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={handleSignOut}
                className="min-h-[40px] px-3.5 py-2 rounded-xl text-sm font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
              >
                Salir
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-6xl mx-auto w-full px-4 sm:px-6 pt-6 pb-24 md:pb-12">
        {!membershipsLoaded ? (
          <div className="py-20 flex items-center justify-center gap-2.5 text-sm text-slate-500">
            <Loader2 className="w-5 h-5 animate-spin text-blue-700" />
            Cargando tus familias…
          </div>
        ) : showOnboardingScreen ? (
          <FamilyOnboarding
            user={user}
            initialInviteCode={pendingInviteCode}
            canCancel={memberships.length > 0}
            onCancel={() => {
              clearPendingInvite();
              setShowAddFamily(false);
            }}
            onCompleted={(familyId, message) => {
              clearPendingInvite();
              setShowAddFamily(false);
              selectFamily(familyId);
              showToast(message);
            }}
          />
        ) : !activeFamily ? (
          <div className="py-20 flex items-center justify-center gap-2.5 text-sm text-slate-500">
            <Loader2 className="w-5 h-5 animate-spin text-blue-700" />
            Abriendo familia…
          </div>
        ) : tab === 'upload' ? (
          <UploadTicketFlow
            user={user}
            familyId={activeFamily.id}
            members={members}
            onCancel={() => setTab('tickets')}
            onSaved={(ticketId) => {
              setSelectedTicketId(ticketId);
              setTab('tickets');
              showToast('Ticket guardado. Ya pueden tildar sus productos.');
            }}
          />
        ) : tab === 'logs' ? (
          <LogsPanel
            user={user}
            onBack={() => setTab('tickets')}
            onNotify={showToast}
          />
        ) : tab === 'family' ? (
          <FamilyPanel
            user={user}
            activeFamily={activeFamily}
            members={members}
            memberships={memberships}
            onSelectFamily={selectFamily}
            onOpenAddFamily={() => setShowAddFamily(true)}
            onOpenPrivacy={openPrivacy}
            onNotify={showToast}
          />
        ) : selectedTicket ? (
          <TicketSplitter
            user={user}
            family={activeFamily}
            members={members}
            ticket={selectedTicket}
            items={ticketItems}
            persistedDebts={ticketDebts}
            loadingItems={itemsLoading}
            onBack={() => setSelectedTicketId(null)}
            onDeleted={() => setSelectedTicketId(null)}
            onNotify={showToast}
          />
        ) : (
          <TicketsList
            activeFamily={activeFamily}
            members={members}
            memberships={memberships}
            tickets={tickets}
            loading={ticketsLoading}
            onSelectFamily={selectFamily}
            onSelectTicket={(id) => setSelectedTicketId(id)}
            onStartUpload={() => setTab('upload')}
            onOpenFamily={() => setTab('family')}
          />
        )}
      </main>

      {/* Mobile Fixed Bottom Navigation (Thumb-zone ergonomic, 3 destinations, 60px) */}
      {!showOnboardingScreen && activeFamily && (
        <nav
          aria-label="Navegación principal"
          className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200/90 pb-safe"
        >
          <div className="grid grid-cols-3 items-center h-[60px]">
            <button
              type="button"
              onClick={() => navigateTab('tickets')}
              aria-current={tab === 'tickets' ? 'page' : undefined}
              className={`relative min-h-[48px] flex flex-col items-center justify-center gap-0.5 transition-all duration-150 active:scale-95 touch-manipulation ${
                tab === 'tickets' ? 'text-blue-700' : 'text-slate-500'
              }`}
            >
              {tab === 'tickets' && (
                <span className="absolute top-0 w-8 h-0.5 rounded-full bg-blue-700" />
              )}
              <Receipt className="w-5 h-5" />
              <span className="text-[11px] font-medium tracking-tight">
                Tickets
              </span>
            </button>

            <button
              type="button"
              onClick={() => navigateTab('upload')}
              aria-current={tab === 'upload' ? 'page' : undefined}
              className={`relative min-h-[48px] flex flex-col items-center justify-center gap-0.5 transition-all duration-150 active:scale-95 touch-manipulation ${
                tab === 'upload' ? 'text-blue-700' : 'text-slate-600'
              }`}
            >
              <span
                className={`w-11 h-7 rounded-xl flex items-center justify-center transition-colors ${
                  tab === 'upload'
                    ? 'bg-blue-700 text-white'
                    : 'bg-blue-50 text-blue-700'
                }`}
              >
                <Plus className="w-4 h-4 stroke-[2.5]" />
              </span>
              <span className="text-[11px] font-semibold tracking-tight">
                Cargar
              </span>
            </button>

            <button
              type="button"
              onClick={() => navigateTab('family')}
              aria-current={tab === 'family' ? 'page' : undefined}
              className={`relative min-h-[48px] flex flex-col items-center justify-center gap-0.5 transition-all duration-150 active:scale-95 touch-manipulation ${
                tab === 'family' ? 'text-blue-700' : 'text-slate-500'
              }`}
            >
              {tab === 'family' && (
                <span className="absolute top-0 w-8 h-0.5 rounded-full bg-blue-700" />
              )}
              <Users className="w-5 h-5" />
              <span className="text-[11px] font-medium tracking-tight">
                Familia
              </span>
            </button>
          </div>
        </nav>
      )}

      {/* Offline Connectivity Banner */}
      <OfflineIndicator />

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-[76px] md:bottom-6 left-1/2 -translate-x-1/2 z-50 max-w-sm w-[calc(100%-2rem)] bg-slate-900 text-white text-sm font-medium px-4 py-3 rounded-xl shadow-lg text-center"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
