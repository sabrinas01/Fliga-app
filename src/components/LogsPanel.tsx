import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Check,
  Copy,
  Info,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import { db } from '../lib/firebase';
import { formatArgDate, isGlobalAdminUser } from '../lib/logger';
import type { AppLogEntry, AppLogLevel, AppLogSource } from '../types/fliga';

interface LogsPanelProps {
  user: User;
  onBack: () => void;
  onNotify?: (message: string) => void;
}

const PAGE_SIZE = 50;

function LevelBadge({ level }: { level: AppLogLevel }) {
  if (level === 'error') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-red-50 text-red-700 border border-red-200">
        <AlertCircle className="w-3 h-3" />
        Error
      </span>
    );
  }
  if (level === 'warning') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
        <AlertTriangle className="w-3 h-3" />
        Aviso
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
      <Info className="w-3 h-3" />
      Info
    </span>
  );
}

function prettyMetadata(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw || '{}';
  }
}

export function LogsPanel({ user, onBack, onNotify }: LogsPanelProps) {
  const isAdmin = isGlobalAdminUser(user);

  const [logs, setLogs] = useState<AppLogEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastDoc, setLastDoc] = useState<QueryDocumentSnapshot | null>(null);
  const [hasMore, setHasMore] = useState(false);

  const [levelFilter, setLevelFilter] = useState<'all' | AppLogLevel>('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | AppLogSource>('all');
  const [searchText, setSearchText] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const [selectedLog, setSelectedLog] = useState<AppLogEntry | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const fetchLogs = useCallback(
    async (mode: 'reset' | 'more') => {
      if (!isAdmin) return;
      if (mode === 'reset') {
        setLoading(true);
        setError(null);
      } else {
        if (!lastDoc) return;
        setLoadingMore(true);
      }

      try {
        const baseRef = collection(db, 'appLogs');
        const q =
          mode === 'more' && lastDoc
            ? query(
                baseRef,
                orderBy('createdAt', 'desc'),
                startAfter(lastDoc),
                limit(PAGE_SIZE)
              )
            : query(baseRef, orderBy('createdAt', 'desc'), limit(PAGE_SIZE));

        const snap = await getDocs(q);
        const batch: AppLogEntry[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AppLogEntry, 'id'>),
        }));

        if (mode === 'reset') {
          setLogs(batch);
        } else {
          setLogs((prev) => [...prev, ...batch]);
        }
        setLastDoc(snap.docs[snap.docs.length - 1] ?? null);
        setHasMore(snap.docs.length === PAGE_SIZE);
      } catch (err) {
        setError(
          err instanceof Error
            ? `No pudimos cargar los logs: ${err.message}`
            : 'No pudimos cargar los logs.'
        );
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [isAdmin, lastDoc]
  );

  useEffect(() => {
    void fetchLogs('reset');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin]);

  const filteredLogs = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    const fromTime = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : null;
    const toTime = dateTo ? new Date(`${dateTo}T23:59:59.999`).getTime() : null;

    return logs.filter((entry) => {
      if (levelFilter !== 'all' && entry.level !== levelFilter) return false;
      if (sourceFilter !== 'all' && entry.source !== sourceFilter) return false;

      if (fromTime !== null || toTime !== null) {
        const ms = entry.createdAt ? entry.createdAt.toDate().getTime() : null;
        if (ms === null) return false;
        if (fromTime !== null && ms < fromTime) return false;
        if (toTime !== null && ms > toTime) return false;
      }

      if (q) {
        const haystack = [
          entry.action,
          entry.errorCode,
          entry.message,
          entry.userName,
          entry.familyId,
          entry.metadata,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [logs, levelFilter, sourceFilter, searchText, dateFrom, dateTo]);

  async function handleCopyDetail(entry: AppLogEntry) {
    const text = [
      `Fecha (AR): ${formatArgDate(entry.createdAt?.toDate())}`,
      `Nivel: ${entry.level}`,
      `Origen: ${entry.source}`,
      `Acción: ${entry.action}`,
      `Código: ${entry.errorCode || '—'}`,
      `Mensaje: ${entry.message}`,
      `Usuario: ${entry.userName || '—'} (${entry.userUid || '—'})`,
      `Familia ID: ${entry.familyId || 'sin familia'}`,
      `Metadata:\n${prettyMetadata(entry.metadata)}`,
    ].join('\n');

    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(entry.id);
      onNotify?.('Detalle del log copiado.');
      setTimeout(() => setCopiedId((prev) => (prev === entry.id ? null : prev)), 2000);
    } catch {
      onNotify?.('No se pudo copiar automáticamente.');
    }
  }

  if (!isAdmin) {
    return (
      <div className="max-w-2xl mx-auto w-full py-12 text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-red-50 text-red-700 border border-red-200 mx-auto flex items-center justify-center">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <h1 className="font-display text-xl font-bold text-slate-900">
          Sin permiso
        </h1>
        <p className="text-sm text-slate-600">
          El registro técnico de logs es de solo lectura para la cuenta administradora.
        </p>
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700"
        >
          Volver
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto w-full space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 flex items-center justify-center transition-colors shrink-0"
            aria-label="Volver"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 truncate">
              Logs del sistema
            </h1>
            <p className="text-xs sm:text-sm text-slate-500">
              Solo lectura · Hora Argentina · Últimos {logs.length} cargados
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void fetchLogs('reset')}
          disabled={loading}
          className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-xs sm:text-sm font-medium text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Actualizar
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Buscar por código, acción, mensaje o usuario…"
            className="w-full min-h-[44px] pl-10 pr-3.5 py-2 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-700"
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <select
            value={levelFilter}
            onChange={(e) => setLevelFilter(e.target.value as 'all' | AppLogLevel)}
            aria-label="Filtrar por nivel"
            className="min-h-[42px] px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-700"
          >
            <option value="all">Todos los niveles</option>
            <option value="error">Error</option>
            <option value="warning">Aviso</option>
            <option value="info">Info</option>
          </select>

          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value as 'all' | AppLogSource)}
            aria-label="Filtrar por origen"
            className="min-h-[42px] px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-700"
          >
            <option value="all">Todos los orígenes</option>
            <option value="server">Servidor</option>
            <option value="client">Cliente</option>
          </select>

          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="Desde fecha"
            className="min-h-[42px] px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-700"
          />

          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="Hasta fecha"
            className="min-h-[42px] px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-700"
          />
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* List */}
      {loading ? (
        <div className="py-16 flex items-center justify-center gap-2.5 text-sm text-slate-500">
          <Loader2 className="w-5 h-5 animate-spin text-blue-700" />
          Cargando logs…
        </div>
      ) : filteredLogs.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
          <p className="text-sm font-semibold text-slate-900">
            No hay logs para mostrar
          </p>
          <p className="text-xs text-slate-500">
            Probá cambiar los filtros o tocar Actualizar cuando ocurra un nuevo evento.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredLogs.map((entry) => (
            <button
              key={entry.id}
              type="button"
              onClick={() => setSelectedLog(entry)}
              className="w-full text-left bg-white hover:bg-slate-50 rounded-2xl border border-slate-200 p-4 space-y-2 transition-colors"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <LevelBadge level={entry.level} />
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                    {entry.source === 'server' ? 'Servidor' : 'Cliente'}
                  </span>
                  {entry.errorCode && (
                    <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded-md bg-slate-900 text-white">
                      {entry.errorCode}
                    </span>
                  )}
                </div>
                <span className="font-mono text-[11px] text-slate-500 whitespace-nowrap">
                  {formatArgDate(entry.createdAt?.toDate())}
                </span>
              </div>

              <div className="space-y-0.5">
                <p className="text-xs font-semibold text-slate-700 truncate">
                  {entry.action}
                </p>
                <p className="text-sm text-slate-900 line-clamp-2 break-words">
                  {entry.message}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                <span>Usuario: {entry.userName || '—'}</span>
                <span>Familia: {entry.familyId || 'sin familia'}</span>
              </div>
            </button>
          ))}

          {hasMore && (
            <div className="pt-2 flex justify-center">
              <button
                type="button"
                onClick={() => void fetchLogs('more')}
                disabled={loadingMore}
                className="min-h-[44px] px-5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-sm font-medium text-slate-700 inline-flex items-center gap-2"
              >
                {loadingMore ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Cargando más…
                  </>
                ) : (
                  'Cargar más'
                )}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Detail Modal */}
      {selectedLog && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSelectedLog(null)}
        >
          <div
            className="bg-white w-full sm:max-w-xl max-h-[90vh] rounded-t-2xl sm:rounded-2xl border border-slate-200 flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 flex-wrap min-w-0">
                <LevelBadge level={selectedLog.level} />
                {selectedLog.errorCode && (
                  <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded-md bg-slate-900 text-white">
                    {selectedLog.errorCode}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedLog(null)}
                aria-label="Cerrar detalle"
                className="min-h-[40px] min-w-[40px] rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-sm">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="bg-[#F5F7FA] rounded-xl p-3">
                  <p className="text-slate-500">Fecha (AR)</p>
                  <p className="font-mono font-semibold text-slate-900 mt-0.5">
                    {formatArgDate(selectedLog.createdAt?.toDate())}
                  </p>
                </div>
                <div className="bg-[#F5F7FA] rounded-xl p-3">
                  <p className="text-slate-500">Origen</p>
                  <p className="font-semibold text-slate-900 mt-0.5">
                    {selectedLog.source === 'server' ? 'Servidor' : 'Cliente'}
                  </p>
                </div>
                <div className="bg-[#F5F7FA] rounded-xl p-3">
                  <p className="text-slate-500">Usuario</p>
                  <p className="font-semibold text-slate-900 mt-0.5 break-all">
                    {selectedLog.userName || '—'}
                  </p>
                  <p className="font-mono text-[11px] text-slate-500 break-all">
                    {selectedLog.userUid || '—'}
                  </p>
                </div>
                <div className="bg-[#F5F7FA] rounded-xl p-3">
                  <p className="text-slate-500">Familia ID</p>
                  <p className="font-mono font-semibold text-slate-900 mt-0.5 break-all">
                    {selectedLog.familyId || 'sin familia'}
                  </p>
                </div>
              </div>

              <div className="space-y-1">
                <p className="text-xs font-semibold text-slate-500">Acción</p>
                <p className="font-mono text-xs bg-[#F5F7FA] rounded-xl px-3 py-2 text-slate-900 break-all">
                  {selectedLog.action}
                </p>
              </div>

              <div className="space-y-1">
                <p className="text-xs font-semibold text-slate-500">Mensaje</p>
                <p className="bg-[#F5F7FA] rounded-xl px-3 py-2.5 text-slate-900 whitespace-pre-wrap break-words">
                  {selectedLog.message}
                </p>
              </div>

              <div className="space-y-1">
                <p className="text-xs font-semibold text-slate-500">Metadata</p>
                <pre className="font-mono text-xs bg-slate-900 text-slate-100 rounded-xl p-3 overflow-x-auto whitespace-pre-wrap break-all">
                  {prettyMetadata(selectedLog.metadata)}
                </pre>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => void handleCopyDetail(selectedLog)}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium inline-flex items-center gap-2 transition-colors"
              >
                {copiedId === selectedLog.id ? (
                  <>
                    <Check className="w-4 h-4" />
                    Copiado
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" />
                    Copiar detalle
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
