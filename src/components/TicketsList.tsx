import {
  ChevronRight,
  FileText,
  Image as ImageIcon,
  Plus,
  Receipt,
  Users,
} from 'lucide-react';
import { formatARS, formatShortDate } from '../lib/calculations';
import type {
  Family,
  FamilyMember,
  FamilyMembership,
  Ticket,
} from '../types/fliga';

interface TicketsListProps {
  activeFamily: Family;
  members: FamilyMember[];
  memberships: FamilyMembership[];
  tickets: Ticket[];
  loading: boolean;
  onSelectFamily: (familyId: string) => void;
  onSelectTicket: (ticketId: string) => void;
  onStartUpload: () => void;
  onOpenFamily: () => void;
}

export function TicketsList({
  activeFamily,
  members,
  memberships,
  tickets,
  loading,
  onSelectFamily,
  onSelectTicket,
  onStartUpload,
  onOpenFamily,
}: TicketsListProps) {
  return (
    <div className="space-y-6">
      {/* Workspace Family Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
              {activeFamily.name}
            </h1>
            {memberships.length > 1 && (
              <select
                value={activeFamily.id}
                onChange={(e) => onSelectFamily(e.target.value)}
                aria-label="Cambiar de familia"
                className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-700"
              >
                {memberships.map((m) => (
                  <option key={m.familyId} value={m.familyId}>
                    {m.familyName}
                  </option>
                ))}
              </select>
            )}
          </div>
          <p className="text-sm text-slate-500">
            {members.length}{' '}
            {members.length === 1 ? 'integrante' : 'integrantes'} ·{' '}
            {tickets.length}{' '}
            {tickets.length === 1 ? 'ticket guardado' : 'tickets guardados'}
          </p>
        </div>

        <button
          type="button"
          onClick={onStartUpload}
          className="min-h-[46px] px-5 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 active:scale-[0.99] text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-all whitespace-nowrap self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          Cargar ticket
        </button>
      </div>

      {/* Prompt to invite family if solo */}
      {members.length === 1 && (
        <div className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <div className="space-y-0.5">
              <p className="text-sm font-semibold text-slate-900">
                Todavía sos el único integrante en {activeFamily.name}
              </p>
              <p className="text-xs sm:text-sm text-slate-600">
                Compartí el enlace o código de invitación para que el resto de
                la familia pueda entrar y tildar sus productos.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenFamily}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-medium text-slate-800 whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            Invitar familia
          </button>
        </div>
      )}

      {/* Tickets List */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100">
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="p-5 flex items-center justify-between gap-4 animate-pulse">
              <div className="space-y-2 flex-1">
                <div className="h-4 w-44 bg-slate-200 rounded" />
                <div className="h-3 w-64 bg-slate-100 rounded" />
              </div>
              <div className="h-5 w-20 bg-slate-200 rounded" />
            </div>
          ))}
        </div>
      ) : tickets.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 px-6 py-14 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[#F5F7FA] border border-slate-200 text-slate-500 mx-auto flex items-center justify-center">
            <Receipt className="w-6 h-6" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h2 className="font-display text-lg font-bold text-slate-900">
              Todavía no cargaron ningún ticket
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Subí la foto o el PDF de la próxima compra del súper, elegí quién
              pagó y cada uno tilda lo suyo desde su celular.
            </p>
          </div>
          <div className="pt-2">
            <button
              type="button"
              onClick={onStartUpload}
              className="min-h-[46px] px-5 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Cargar primer ticket
            </button>
          </div>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden divide-y divide-slate-100">
          {tickets.map((ticket) => {
            const isPdf = ticket.fileMimeType === 'application/pdf';
            return (
              <button
                key={ticket.id}
                type="button"
                onClick={() => onSelectTicket(ticket.id)}
                className="w-full min-h-[72px] px-4 sm:px-6 py-4 text-left hover:bg-slate-50 active:bg-slate-100/70 transition-colors flex items-center justify-between gap-4"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#F5F7FA] border border-slate-200/80 text-slate-600 flex items-center justify-center shrink-0">
                    {isPdf ? (
                      <FileText className="w-5 h-5" />
                    ) : (
                      <ImageIcon className="w-5 h-5" />
                    )}
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-sm sm:text-base font-semibold text-slate-900 truncate">
                      {ticket.storeName}
                    </p>
                    <p className="text-xs sm:text-sm text-slate-500 truncate">
                      {formatShortDate(ticket.purchaseDate)} · Pagó{' '}
                      {ticket.payerName} · {ticket.itemCount}{' '}
                      {ticket.itemCount === 1 ? 'ítem' : 'ítems'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  <span className="font-mono tabular-nums text-sm sm:text-base font-semibold text-slate-900">
                    {formatARS(ticket.declaredTotal)}
                  </span>
                  <ChevronRight className="w-4 h-4 text-slate-400" />
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
