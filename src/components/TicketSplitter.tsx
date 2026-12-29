import React, { useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { Avatar } from './Avatar';
import {
  calculateTicketSettlement,
  formatARS,
  formatShortDate,
} from '../lib/calculations';
import {
  addTicketItem,
  deleteTicket,
  deleteTicketItem,
  loadTicketAttachment,
  syncTicketDebts,
  toggleItemClaim,
  updateTicketItem,
  updateTicketMeta,
} from '../lib/fligaService';
import {
  BLUEPRINT_LIMITS,
  type Family,
  type FamilyMember,
  type Ticket,
  type TicketAttachment,
  type TicketDebt,
  type TicketItem,
} from '../types/fliga';

interface TicketSplitterProps {
  user: User;
  family: Family;
  members: FamilyMember[];
  ticket: Ticket;
  items: TicketItem[];
  persistedDebts: TicketDebt[];
  loadingItems: boolean;
  onBack: () => void;
  onDeleted: () => void;
  onNotify: (msg: string) => void;
}

type ItemFilter = 'all' | 'unclaimed' | 'mine';

export function TicketSplitter({
  user,
  family,
  members,
  ticket,
  items,
  persistedDebts,
  loadingItems,
  onBack,
  onDeleted,
  onNotify,
}: TicketSplitterProps) {
  const [filter, setFilter] = useState<ItemFilter>('all');
  const [optimisticClaims, setOptimisticClaims] = useState<
    Record<string, boolean>
  >({});
  const [editMode, setEditMode] = useState(false);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editQty, setEditQty] = useState('1');
  const [editPrice, setEditPrice] = useState('0');
  const [savingItem, setSavingItem] = useState(false);

  // Add item form (HU-002 / H5)
  const [showAddForm, setShowAddForm] = useState(false);
  const [newItemName, setNewItemName] = useState('');
  const [newItemQty, setNewItemQty] = useState('1');
  const [newItemPrice, setNewItemPrice] = useState('');

  // Expandable member breakdown (H6)
  const [expandedMembers, setExpandedMembers] = useState<
    Record<string, boolean>
  >({});

  // Ticket metadata edit modal
  const [showMetaModal, setShowMetaModal] = useState(false);
  const [metaStore, setMetaStore] = useState(ticket.storeName);
  const [metaDate, setMetaDate] = useState(ticket.purchaseDate);
  const [metaTotal, setMetaTotal] = useState(String(ticket.declaredTotal));
  const [metaPayerUid, setMetaPayerUid] = useState(ticket.payerUid);
  const [savingMeta, setSavingMeta] = useState(false);

  // Delete confirmation modal
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deletingTicket, setDeletingTicket] = useState(false);

  // Receipt attachment viewer modal
  const [showReceiptModal, setShowReceiptModal] = useState(false);
  const [loadingAttachment, setLoadingAttachment] = useState(false);
  const [attachment, setAttachment] = useState<TicketAttachment | null>(null);

  const memberByUid = useMemo(() => {
    const map = new Map<string, FamilyMember>();
    for (const m of members) map.set(m.uid, m);
    return map;
  }, [members]);

  // Merge optimistic claims for instant <=200ms feedback
  const effectiveItems = useMemo(() => {
    return items.map((item) => {
      if (!(item.id in optimisticClaims)) return item;
      const shouldBeClaimed = optimisticClaims[item.id];
      const alreadyHas = item.claimedBy.includes(user.uid);
      if (shouldBeClaimed === alreadyHas) return item;
      const nextClaimed = shouldBeClaimed
        ? [...item.claimedBy, user.uid]
        : item.claimedBy.filter((uid) => uid !== user.uid);
      return { ...item, claimedBy: nextClaimed };
    });
  }, [items, optimisticClaims, user.uid]);

  const summary = useMemo(
    () =>
      calculateTicketSettlement(
        effectiveItems,
        members,
        ticket.payerUid,
        ticket.declaredTotal
      ),
    [effectiveItems, members, ticket.payerUid, ticket.declaredTotal]
  );

  const mySettlement = useMemo(
    () => summary.settlements.find((s) => s.uid === user.uid) ?? null,
    [summary.settlements, user.uid]
  );

  const isPayer = ticket.payerUid === user.uid;
  const canDeleteTicket =
    ticket.uploadedByUid === user.uid || family.createdBy === user.uid;

  const visibleItems = useMemo(() => {
    if (filter === 'unclaimed') {
      return effectiveItems.filter((it) => it.claimedBy.length === 0);
    }
    if (filter === 'mine') {
      return effectiveItems.filter((it) => it.claimedBy.includes(user.uid));
    }
    return effectiveItems;
  }, [effectiveItems, filter, user.uid]);

  async function handleToggleItem(item: TicketItem) {
    if (editMode) return;
    const currentlyClaimed = item.claimedBy.includes(user.uid);
    const nextState = !currentlyClaimed;

    const nextItems = effectiveItems.map((it) => {
      if (it.id !== item.id) return it;
      const nextClaimed = nextState
        ? Array.from(new Set([...it.claimedBy, user.uid]))
        : it.claimedBy.filter((uid) => uid !== user.uid);
      return { ...it, claimedBy: nextClaimed };
    });

    setOptimisticClaims((prev) => ({ ...prev, [item.id]: nextState }));
    try {
      await toggleItemClaim(
        family.id,
        ticket.id,
        item.id,
        user.uid,
        currentlyClaimed
      );
      await syncTicketDebts(
        family.id,
        ticket.id,
        ticket.payerUid,
        ticket.payerName,
        ticket.declaredTotal,
        nextItems,
        members,
        persistedDebts
      );
    } catch {
      onNotify('No se pudo actualizar el tilde. Intentá nuevamente.');
    } finally {
      setOptimisticClaims((prev) => {
        const copy = { ...prev };
        delete copy[item.id];
        return copy;
      });
    }
  }

  function startEditingItem(item: TicketItem) {
    setEditingItemId(item.id);
    setEditName(item.name);
    setEditQty(String(item.quantity));
    setEditPrice(String(item.price));
  }

  async function handleSaveItemEdit(itemId: string) {
    setSavingItem(true);
    try {
      const nextQty = Number(editQty.replace(',', '.')) || 1;
      const nextPrice = Number(editPrice.replace(',', '.')) || 0;
      await updateTicketItem(family.id, ticket.id, itemId, {
        name: editName,
        quantity: nextQty,
        price: nextPrice,
      });
      const nextItems = items.map((it) =>
        it.id === itemId
          ? { ...it, name: editName, quantity: nextQty, price: nextPrice }
          : it
      );
      await syncTicketDebts(
        family.id,
        ticket.id,
        ticket.payerUid,
        ticket.payerName,
        ticket.declaredTotal,
        nextItems,
        members,
        persistedDebts
      );
      setEditingItemId(null);
      onNotify('Ítem actualizado.');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'No se pudo editar el ítem.'
      );
    } finally {
      setSavingItem(false);
    }
  }

  async function handleDeleteItem(itemId: string) {
    try {
      await deleteTicketItem(family.id, ticket.id, itemId, items.length);
      const nextItems = items.filter((it) => it.id !== itemId);
      await syncTicketDebts(
        family.id,
        ticket.id,
        ticket.payerUid,
        ticket.payerName,
        ticket.declaredTotal,
        nextItems,
        members,
        persistedDebts
      );
      onNotify('Ítem eliminado.');
    } catch {
      onNotify('No se pudo eliminar el ítem.');
    }
  }

  async function handleAddItem(e: React.FormEvent) {
    e.preventDefault();
    if (!newItemName.trim()) return;
    setSavingItem(true);
    try {
      const nextOrder =
        items.reduce((max, i) => Math.max(max, i.orderIndex), -1) + 1;
      await addTicketItem(
        family.id,
        ticket.id,
        {
          name: newItemName,
          quantity: Number(newItemQty.replace(',', '.')) || 1,
          price: Number(newItemPrice.replace(',', '.')) || 0,
        },
        nextOrder,
        items.length
      );
      setNewItemName('');
      setNewItemQty('1');
      setNewItemPrice('');
      setShowAddForm(false);
      onNotify('Ítem agregado al ticket.');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'No se pudo agregar el ítem.'
      );
    } finally {
      setSavingItem(false);
    }
  }

  async function handleOpenReceiptViewer() {
    setShowReceiptModal(true);
    if (attachment || !ticket.hasAttachment) return;
    setLoadingAttachment(true);
    try {
      const loaded = await loadTicketAttachment(family.id, ticket.id);
      setAttachment(loaded);
    } catch {
      onNotify('No se pudo cargar el comprobante guardado.');
    } finally {
      setLoadingAttachment(false);
    }
  }

  function openMetaModal() {
    setMetaStore(ticket.storeName);
    setMetaDate(ticket.purchaseDate);
    setMetaTotal(String(ticket.declaredTotal));
    setMetaPayerUid(ticket.payerUid);
    setShowMetaModal(true);
  }

  async function handleSaveMeta(e: React.FormEvent) {
    e.preventDefault();
    const payer = memberByUid.get(metaPayerUid);
    if (!payer) return;
    setSavingMeta(true);
    try {
      const nextDeclaredTotal = Number(metaTotal.replace(',', '.')) || 0;
      await updateTicketMeta(family.id, ticket.id, {
        storeName: metaStore,
        purchaseDate: metaDate,
        declaredTotal: nextDeclaredTotal,
        payerUid: payer.uid,
        payerName: payer.displayName,
      });
      await syncTicketDebts(
        family.id,
        ticket.id,
        payer.uid,
        payer.displayName,
        nextDeclaredTotal,
        items,
        members,
        persistedDebts
      );
      setShowMetaModal(false);
      onNotify('Datos del ticket actualizados.');
    } catch {
      onNotify('No se pudieron actualizar los datos del ticket.');
    } finally {
      setSavingMeta(false);
    }
  }

  async function handleDeleteTicket() {
    setDeletingTicket(true);
    try {
      await deleteTicket(
        family.id,
        ticket.id,
        items.map((i) => i.id),
        ticket.hasAttachment,
        persistedDebts.map((d) => d.debtorUid)
      );
      onNotify('Ticket eliminado.');
      onDeleted();
    } catch {
      onNotify('No se pudo eliminar el ticket.');
      setDeletingTicket(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Top Bar of Ticket Detail */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 flex items-center justify-center transition-colors shrink-0"
            aria-label="Volver a tickets"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 truncate">
              {ticket.storeName}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 truncate">
              {formatShortDate(ticket.purchaseDate)} · Pagó {ticket.payerName} ·
              Total {formatARS(ticket.declaredTotal)}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={handleOpenReceiptViewer}
            className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs sm:text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <Eye className="w-4 h-4" />
            Ver ticket
          </button>
          <button
            type="button"
            onClick={openMetaModal}
            className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs sm:text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <Pencil className="w-4 h-4" />
            Datos
          </button>
        </div>
      </div>

      {/* RN-002 Discrepancy Warning (non-blocking) */}
      {summary.hasDiscrepancy && (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 text-sm text-amber-950">
            <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="font-semibold">
                Hay una diferencia de {formatARS(Math.abs(summary.difference))}{' '}
                con el total del ticket
              </p>
              <p className="text-xs sm:text-sm text-amber-900">
                Los ítems suman{' '}
                <span className="font-mono tabular-nums font-semibold">
                  {formatARS(summary.itemsSum)}
                </span>{' '}
                y el total declarado es{' '}
                <span className="font-mono tabular-nums font-semibold">
                  {formatARS(summary.declaredTotal)}
                </span>
                . Podés seguir tildando normalmente o corregir los ítems a mano.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setEditMode(true)}
            className="min-h-[42px] px-3.5 py-2 rounded-xl bg-white border border-amber-300 hover:bg-amber-100/60 text-amber-950 text-xs font-medium whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            Corregir ítems
          </button>
        </div>
      )}

      {/* Main 2-Column Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Checkable Items List (HU-001 & HU-002) */}
        <section className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
            {/* Filter segmented control */}
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => setFilter('all')}
                className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                  filter === 'all'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Todos ({effectiveItems.length})
              </button>
              <button
                type="button"
                onClick={() => setFilter('unclaimed')}
                className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                  filter === 'unclaimed'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Sin tildar ({summary.unclaimedItems.length})
              </button>
              <button
                type="button"
                onClick={() => setFilter('mine')}
                className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                  filter === 'mine'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Mis ítems ({mySettlement?.claimedItems.length ?? 0})
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setEditMode((v) => !v);
                setEditingItemId(null);
              }}
              className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                editMode
                  ? 'bg-blue-700 text-white'
                  : 'border border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
              }`}
            >
              {editMode ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  Listo
                </>
              ) : (
                <>
                  <Pencil className="w-3.5 h-3.5" />
                  Editar ítems
                </>
              )}
            </button>
          </div>

          {!editMode && (
            <div className="px-4 sm:px-5 py-2.5 bg-[#F5F7FA] border-b border-slate-100 text-xs text-slate-600">
              Tocá cada producto que sea tuyo. Si lo tildan entre varios, se
              divide en partes iguales.
            </div>
          )}

          {loadingItems ? (
            <div className="p-6 space-y-3 animate-pulse">
              {[0, 1, 2, 3].map((idx) => (
                <div key={idx} className="h-14 bg-slate-100 rounded-xl" />
              ))}
            </div>
          ) : visibleItems.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              {filter === 'all'
                ? 'Este ticket todavía no tiene ítems cargados.'
                : filter === 'unclaimed'
                  ? 'Todos los productos ya fueron tildados.'
                  : 'Todavía no tildaste ningún producto en este ticket.'}
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {visibleItems.map((item) => {
                const isClaimedByMe = item.claimedBy.includes(user.uid);
                const claimCount = item.claimedBy.length;
                const sharePrice =
                  claimCount > 0 ? item.price / claimCount : item.price;
                const claimerNames = item.claimedBy.map((uid) => {
                  const m = memberByUid.get(uid);
                  if (!m) return 'Integrante';
                  return uid === user.uid ? 'Vos' : m.displayName.split(' ')[0];
                });

                if (editMode && editingItemId === item.id) {
                  return (
                    <li key={item.id} className="p-4 bg-blue-50/40 space-y-3">
                      <div className="grid grid-cols-12 gap-2">
                        <input
                          type="text"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          maxLength={BLUEPRINT_LIMITS.ITEM_NAME_MAX}
                          className="col-span-12 sm:col-span-6 min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm"
                          placeholder="Nombre"
                        />
                        <input
                          type="number"
                          inputMode="decimal"
                          step="any"
                          min="0.01"
                          value={editQty}
                          onChange={(e) => setEditQty(e.target.value)}
                          className="col-span-4 sm:col-span-2 min-h-[44px] px-2.5 py-2 rounded-xl border border-slate-300 bg-white font-mono tabular-nums text-sm"
                          placeholder="Cant."
                        />
                        <input
                          type="number"
                          inputMode="decimal"
                          step="0.01"
                          min="0"
                          value={editPrice}
                          onChange={(e) => setEditPrice(e.target.value)}
                          className="col-span-8 sm:col-span-4 min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 bg-white font-mono tabular-nums text-sm text-right"
                          placeholder="Precio"
                        />
                      </div>
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingItemId(null)}
                          className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-medium text-slate-700"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveItemEdit(item.id)}
                          disabled={savingItem}
                          className="min-h-[40px] px-4 py-1.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium"
                        >
                          Guardar cambio
                        </button>
                      </div>
                    </li>
                  );
                }

                return (
                  <li key={item.id}>
                    {editMode ? (
                      <div className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 truncate">
                            {item.name}
                            {item.quantity !== 1 && (
                              <span className="text-slate-500 font-normal">
                                {' '}
                                × {item.quantity}
                              </span>
                            )}
                          </p>
                          <p className="font-mono tabular-nums text-xs text-slate-500">
                            {formatARS(item.price)}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => startEditingItem(item)}
                            className="min-h-[44px] min-w-[44px] rounded-xl text-slate-600 hover:text-blue-700 hover:bg-blue-50 flex items-center justify-center transition-colors"
                            aria-label={`Editar ${item.name}`}
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteItem(item.id)}
                            className="min-h-[44px] min-w-[44px] rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 flex items-center justify-center transition-colors"
                            aria-label={`Eliminar ${item.name}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleToggleItem(item)}
                        className={`w-full min-h-[64px] px-4 sm:px-5 py-3.5 text-left flex items-center justify-between gap-3.5 transition-colors ${
                          isClaimedByMe
                            ? 'bg-blue-50/70 hover:bg-blue-50'
                            : 'bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          <span
                            className={`w-6 h-6 rounded-lg border flex items-center justify-center shrink-0 transition-colors ${
                              isClaimedByMe
                                ? 'bg-blue-700 border-blue-700 text-white'
                                : 'bg-white border-slate-300'
                            }`}
                          >
                            {isClaimedByMe && <Check className="w-3.5 h-3.5" />}
                          </span>
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-sm sm:text-[15px] font-medium text-slate-900 leading-snug">
                              {item.name}
                              {item.quantity !== 1 && (
                                <span className="text-slate-500 font-normal">
                                  {' '}
                                  × {item.quantity}
                                </span>
                              )}
                            </p>
                            <p className="text-xs text-slate-500 truncate">
                              {claimCount === 0
                                ? 'Sin asignar todavía'
                                : claimerNames.join(' · ')}
                              {claimCount > 1 && (
                                <span className="font-mono tabular-nums text-blue-700">
                                  {' '}
                                  · {formatARS(sharePrice)} c/u
                                </span>
                              )}
                            </p>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <p className="font-mono tabular-nums text-sm sm:text-[15px] font-semibold text-slate-900">
                            {formatARS(item.price)}
                          </p>
                        </div>
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {/* Add Item Bar */}
          <div className="p-4 border-t border-slate-100 bg-[#F5F7FA]/60">
            {showAddForm ? (
              <form onSubmit={handleAddItem} className="space-y-3">
                <div className="grid grid-cols-12 gap-2">
                  <input
                    type="text"
                    value={newItemName}
                    onChange={(e) => setNewItemName(e.target.value)}
                    maxLength={BLUEPRINT_LIMITS.ITEM_NAME_MAX}
                    placeholder="Nombre del producto"
                    required
                    className="col-span-12 sm:col-span-6 min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm"
                  />
                  <input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0.01"
                    value={newItemQty}
                    onChange={(e) => setNewItemQty(e.target.value)}
                    placeholder="Cant."
                    className="col-span-4 sm:col-span-2 min-h-[44px] px-2.5 py-2 rounded-xl border border-slate-300 bg-white font-mono tabular-nums text-sm"
                  />
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    value={newItemPrice}
                    onChange={(e) => setNewItemPrice(e.target.value)}
                    placeholder="Precio"
                    required
                    className="col-span-8 sm:col-span-4 min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 bg-white font-mono tabular-nums text-sm text-right"
                  />
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddForm(false)}
                    className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-medium text-slate-700"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={savingItem}
                    className="min-h-[40px] px-4 py-1.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium"
                  >
                    Agregar producto
                  </button>
                </div>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setShowAddForm(true)}
                className="w-full min-h-[44px] px-4 py-2 rounded-xl border border-dashed border-slate-300 hover:border-blue-600 bg-white text-xs sm:text-sm font-medium text-slate-700 hover:text-blue-700 inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Plus className="w-4 h-4" />
                Agregar ítem faltante
              </button>
            )}
          </div>
        </section>

        {/* Right: Live Settlement & Debt Summary (HU-006, RN-007, H6) */}
        <aside className="lg:col-span-5 lg:sticky lg:top-20 space-y-5">
          {/* Primary Personal Figure Card */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            {isPayer ? (
              <>
                <div className="space-y-1">
                  <p className="text-xs font-medium text-blue-700">
                    Pagaste vos este ticket
                  </p>
                  <p className="text-sm text-slate-600">
                    Total a cobrar de integrantes
                  </p>
                  <p className="font-mono tabular-nums text-3xl sm:text-4xl font-bold text-slate-900 tracking-tight">
                    {formatARS(summary.totalOwedToPayer)}
                  </p>
                </div>
                <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-sm">
                  <span className="text-slate-600">
                    Tu consumo propio (sin deuda)
                  </span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900">
                    {formatARS(summary.payerOwnTotal)}
                  </span>
                </div>
              </>
            ) : (
              <>
                <div className="space-y-1">
                  <p className="text-xs font-medium text-blue-700">
                    Tu total a transferir
                  </p>
                  <p className="text-sm text-slate-600">
                    A <span className="font-semibold text-slate-900">{ticket.payerName}</span>
                  </p>
                  <p className="font-mono tabular-nums text-3xl sm:text-4xl font-bold text-blue-700 tracking-tight">
                    {formatARS(mySettlement?.debtToPayer ?? 0)}
                  </p>
                </div>
                <p className="text-xs text-slate-500 pt-3 border-t border-slate-100 leading-relaxed">
                  {mySettlement && mySettlement.claimedItems.length > 0
                    ? `Corresponde a ${mySettlement.claimedItems.length} ${
                        mySettlement.claimedItems.length === 1
                          ? 'producto tildado'
                          : 'productos tildados'
                      }. Realizá la transferencia desde tu banco o billetera.`
                    : 'Tildá tus productos de la lista para ver cuánto transferir.'}
                </p>
              </>
            )}
          </div>

          {/* Per-Member Debt Breakdown (H6) */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-slate-900">
                Cuánto debe cada integrante
              </h2>
              <span className="text-xs text-slate-500">
                a {ticket.payerName.split(' ')[0]}
              </span>
            </div>

            <div className="divide-y divide-slate-100">
              {summary.settlements.map((s) => {
                const expanded = Boolean(expandedMembers[s.uid]);
                const hasItems = s.claimedItems.length > 0;
                return (
                  <div key={s.uid} className="py-3 first:pt-0 last:pb-0">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedMembers((prev) => ({
                          ...prev,
                          [s.uid]: !prev[s.uid],
                        }))
                      }
                      className="w-full min-h-[48px] flex items-center justify-between gap-3 text-left"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <Avatar
                          name={s.displayName}
                          photoURL={s.photoURL}
                          size="sm"
                          accent={s.uid === user.uid}
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 truncate">
                            {s.displayName}
                            {s.uid === user.uid ? ' (vos)' : ''}
                          </p>
                          <p className="text-xs text-slate-500">
                            {s.isPayer
                              ? `Pagó el ticket · ${formatARS(s.totalClaimed)} propios`
                              : `${s.claimedItems.length} ${
                                  s.claimedItems.length === 1 ? 'ítem' : 'ítems'
                                }`}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`font-mono tabular-nums text-sm font-bold ${
                            s.isPayer
                              ? 'text-slate-400'
                              : s.debtToPayer > 0
                                ? 'text-slate-900'
                                : 'text-slate-400'
                          }`}
                        >
                          {s.isPayer ? '$0' : formatARS(s.debtToPayer)}
                        </span>
                        {hasItems &&
                          (expanded ? (
                            <ChevronUp className="w-4 h-4 text-slate-400" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-slate-400" />
                          ))}
                      </div>
                    </button>

                    {expanded && hasItems && (
                      <ul className="mt-2.5 ml-11 pl-3 border-t border-slate-100 pt-2 space-y-1.5">
                        {s.claimedItems.map((ci) => (
                          <li
                            key={ci.itemId}
                            className="flex items-center justify-between gap-2 text-xs text-slate-600"
                          >
                            <span className="truncate">
                              {ci.itemName}
                              {ci.sharedWithCount > 1
                                ? ` (÷ ${ci.sharedWithCount})`
                                : ''}
                            </span>
                            <span className="font-mono tabular-nums text-slate-800 shrink-0">
                              {formatARS(ci.sharePrice)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Unclaimed progress footer */}
            <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
              <span>
                {summary.unclaimedItems.length === 0
                  ? 'Todos los productos fueron asignados'
                  : `${summary.unclaimedItems.length} ${
                      summary.unclaimedItems.length === 1
                        ? 'ítem sin tildar'
                        : 'ítems sin tildar'
                    }`}
              </span>
              <span className="font-mono tabular-nums font-medium text-slate-700">
                {formatARS(summary.unclaimedTotal)}
              </span>
            </div>
          </div>

          {canDeleteTicket && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-medium text-slate-500 hover:text-red-600 hover:bg-red-50 inline-flex items-center gap-1.5 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Eliminar ticket
              </button>
            </div>
          )}
        </aside>
      </div>

      {/* Receipt Attachment Viewer Modal */}
      {showReceiptModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowReceiptModal(false)}
        >
          <div
            className="w-full sm:max-w-2xl max-h-[90vh] bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="font-display text-base font-bold text-slate-900 truncate">
                  Comprobante guardado
                </h3>
                <p className="text-xs text-slate-500 truncate">
                  {ticket.fileName}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {attachment && (
                  <a
                    href={attachment.dataUrl}
                    download={attachment.fileName}
                    className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Descargar
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setShowReceiptModal(false)}
                  className="min-h-[40px] min-w-[40px] rounded-xl hover:bg-slate-100 text-slate-600 flex items-center justify-center"
                  aria-label="Cerrar"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-4 sm:p-6 overflow-auto bg-[#F5F7FA] flex-1 flex items-center justify-center min-h-[280px]">
              {loadingAttachment ? (
                <div className="flex items-center gap-2 text-sm text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Cargando comprobante…
                </div>
              ) : !ticket.hasAttachment || !attachment ? (
                <p className="text-sm text-slate-600 text-center max-w-sm">
                  El archivo PDF original superaba el límite de vista previa
                  integrada, pero todos los ítems y datos del ticket quedaron
                  guardados.
                </p>
              ) : attachment.mimeType === 'application/pdf' ? (
                <iframe
                  src={attachment.dataUrl}
                  title="Comprobante PDF"
                  className="w-full h-[65vh] rounded-xl border border-slate-200 bg-white"
                />
              ) : (
                <img
                  src={attachment.dataUrl}
                  alt={`Comprobante de ${ticket.storeName}`}
                  className="max-w-full max-h-[68vh] rounded-xl border border-slate-200 object-contain bg-white"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Metadata Edit Modal */}
      {showMetaModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowMetaModal(false)}
        >
          <form
            onSubmit={handleSaveMeta}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 p-6 space-y-5"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-slate-900">
                Editar datos del ticket
              </h3>
              <button
                type="button"
                onClick={() => setShowMetaModal(false)}
                className="min-h-[40px] min-w-[40px] rounded-xl hover:bg-slate-100 text-slate-500 flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-600">
                  Comercio
                </label>
                <input
                  type="text"
                  value={metaStore}
                  onChange={(e) => setMetaStore(e.target.value)}
                  maxLength={BLUEPRINT_LIMITS.STORE_NAME_MAX}
                  required
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-600">
                  Fecha
                </label>
                <input
                  type="date"
                  value={metaDate}
                  onChange={(e) => setMetaDate(e.target.value)}
                  required
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-600">
                  Quién pagó
                </label>
                <select
                  value={metaPayerUid}
                  onChange={(e) => setMetaPayerUid(e.target.value)}
                  required
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm"
                >
                  {members.map((m) => (
                    <option key={m.uid} value={m.uid}>
                      {m.displayName}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-600">
                  Total declarado del ticket ($)
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  value={metaTotal}
                  onChange={(e) => setMetaTotal(e.target.value)}
                  required
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 font-mono tabular-nums text-sm"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setShowMetaModal(false)}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 text-sm font-medium text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingMeta}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium"
              >
                {savingMeta ? 'Guardando…' : 'Guardar'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Confirm Ticket Delete Modal */}
      {confirmDelete && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setConfirmDelete(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 p-6 space-y-5"
          >
            <div className="space-y-1.5">
              <h3 className="font-display text-lg font-bold text-slate-900">
                ¿Eliminar este ticket?
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Se borrarán todos los ítems y tildes de{' '}
                <span className="font-semibold text-slate-900">
                  {ticket.storeName}
                </span>{' '}
                para toda la familia.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                disabled={deletingTicket}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 text-sm font-medium text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleDeleteTicket}
                disabled={deletingTicket}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-medium"
              >
                {deletingTicket ? 'Eliminando…' : 'Eliminar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
