import React, { useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Camera,
  Check,
  FileText,
  Loader2,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { formatARS, roundCurrency } from '../lib/calculations';
import {
  buildSavedAttachmentDataUrl,
  prepareReceiptForOcr,
  readFileAsDataUrl,
  validateReceiptFile,
} from '../lib/fileUtils';
import { saveTicketWithItems } from '../lib/fligaService';
import { logClientEvent, logFamilyActivity } from '../lib/logger';
import {
  BLUEPRINT_LIMITS,
  type AllowedMimeType,
  type DraftReceiptItem,
  type FamilyMember,
  type ParsedReceiptResult,
} from '../types/fliga';

interface UploadTicketFlowProps {
  user: User;
  familyId: string;
  members: FamilyMember[];
  onCancel: () => void;
  onSaved: (ticketId: string) => void;
}

function makeLocalId(): string {
  return `draft_${Math.random().toString(36).slice(2, 10)}`;
}

export function UploadTicketFlow({
  user,
  familyId,
  members,
  onCancel,
  onSaved,
}: UploadTicketFlowProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [step, setStep] = useState<'select' | 'review'>('select');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileDataUrl, setFileDataUrl] = useState<string | null>(null);
  const [fileMimeType, setFileMimeType] = useState<AllowedMimeType | null>(
    null
  );
  const [payerUid, setPayerUid] = useState<string>('');

  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ocrNotice, setOcrNotice] = useState<string | null>(null);

  // Review step editable fields
  const [storeName, setStoreName] = useState('Compra compartida');
  const [purchaseDate, setPurchaseDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [declaredTotalInput, setDeclaredTotalInput] = useState('0');
  const [items, setItems] = useState<DraftReceiptItem[]>([]);

  const selectedPayer = useMemo(
    () => members.find((m) => m.uid === payerUid) ?? null,
    [members, payerUid]
  );

  const itemsSum = useMemo(
    () =>
      roundCurrency(
        items.reduce((acc, item) => acc + (Number(item.price) || 0), 0)
      ),
    [items]
  );

  const declaredTotal = useMemo(() => {
    const parsed = Number(declaredTotalInput.replace(',', '.'));
    return Number.isFinite(parsed) && parsed >= 0 ? roundCurrency(parsed) : 0;
  }, [declaredTotalInput]);

  const discrepancy = useMemo(
    () => roundCurrency(itemsSum - declaredTotal),
    [itemsSum, declaredTotal]
  );
  const hasDiscrepancy = Math.abs(discrepancy) >= 1;

  async function handleFilePicked(file: File | null) {
    if (!file) return;
    setError(null);
    const { error: validationErr, mimeType } = validateReceiptFile(file);
    if (validationErr || !mimeType) {
      setError(validationErr ?? 'Formato no permitido.');
      setSelectedFile(null);
      setFileDataUrl(null);
      setFileMimeType(null);
      return;
    }

    try {
      const dataUrl = await readFileAsDataUrl(file);
      setSelectedFile(file);
      setFileDataUrl(dataUrl);
      setFileMimeType(mimeType);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo leer el archivo.'
      );
    }
  }

  async function handleAnalyzeReceipt() {
    if (!selectedFile || !fileDataUrl || !fileMimeType) {
      setError('Adjuntá primero una foto o PDF del ticket (RN-003).');
      return;
    }
    if (!payerUid) {
      setError('Elegí quién pagó el ticket antes de continuar (RN-004).');
      return;
    }

    setParsing(true);
    setError(null);
    setOcrNotice(null);

    try {
      const ocrPayload = await prepareReceiptForOcr(fileDataUrl, fileMimeType);
      const idToken = await user.getIdToken();
      const response = await fetch('/api/parse-receipt', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          data: ocrPayload.dataUrl,
          mimeType: ocrPayload.mimeType,
          fileName: selectedFile.name,
          familyId,
        }),
      });

      const payload = (await response.json()) as Partial<ParsedReceiptResult> & {
        error?: string;
        code?: string;
      };

      if (!response.ok) {
        void logClientEvent({
          user,
          level: 'error',
          action: 'ocr_parse_receipt',
          errorCode: payload.code || `HTTP_${response.status}`,
          message:
            payload.error ||
            'No pudimos leer el ticket automáticamente.',
          familyId,
          metadata: {
            status: response.status,
            mimeType: ocrPayload.mimeType,
            fileSize: selectedFile.size,
            fileName: selectedFile.name,
          },
        });
        throw new Error(
          payload.error ||
            'No pudimos leer el ticket automáticamente. Podés cargar los ítems a mano.'
        );
      }

      const extractedItems: DraftReceiptItem[] = Array.isArray(payload.items)
        ? payload.items.map((it) => ({
            localId: makeLocalId(),
            name: it.name,
            quantity: it.quantity || 1,
            price: it.price || 0,
          }))
        : [];

      setStoreName(payload.storeName || 'Compra compartida');
      setPurchaseDate(
        payload.purchaseDate || new Date().toISOString().slice(0, 10)
      );
      const totalVal =
        typeof payload.declaredTotal === 'number' && payload.declaredTotal > 0
          ? payload.declaredTotal
          : extractedItems.reduce((sum, i) => sum + i.price, 0);
      setDeclaredTotalInput(String(roundCurrency(totalVal)));

      if (extractedItems.length > 0) {
        setItems(extractedItems);
      } else {
        setItems([{ localId: makeLocalId(), name: '', quantity: 1, price: 0 }]);
      }

      if (!payload.readable || extractedItems.length === 0) {
        setOcrNotice(
          payload.notes ||
            'El ticket no se pudo leer con claridad. Podés cargar los productos manualmente acá abajo.'
        );
      } else if (payload.notes) {
        setOcrNotice(payload.notes);
      }

      setStep('review');
    } catch (err) {
      // H5: Never block the user if OCR fails; offer immediate manual entry
      if (!(err instanceof Error && err.message.includes('Código:'))) {
        void logClientEvent({
          user,
          level: 'error',
          action: 'ocr_parse_receipt_client',
          errorCode: 'CLIENT_FETCH_ERROR',
          message:
            err instanceof Error
              ? err.message
              : 'Falló la lectura automática del ticket.',
          familyId,
          metadata: {
            mimeType: fileMimeType,
            fileSize: selectedFile?.size ?? 0,
            fileName: selectedFile?.name ?? '',
          },
        });
      }
      setError(
        err instanceof Error
          ? err.message
          : 'Falló la lectura automática del ticket.'
      );
    } finally {
      setParsing(false);
    }
  }

  function handleContinueManual() {
    if (!selectedFile || !fileMimeType) {
      setError('Adjuntá primero una foto o PDF del ticket (RN-003).');
      return;
    }
    if (!payerUid) {
      setError('Elegí quién pagó el ticket antes de continuar (RN-004).');
      return;
    }
    setError(null);
    setOcrNotice(
      'Modo carga manual activo: agregá los productos y el total del ticket.'
    );
    if (items.length === 0) {
      setItems([{ localId: makeLocalId(), name: '', quantity: 1, price: 0 }]);
    }
    setStep('review');
  }

  function updateDraftItem(
    localId: string,
    field: 'name' | 'quantity' | 'price',
    rawValue: string
  ) {
    setItems((prev) =>
      prev.map((item) => {
        if (item.localId !== localId) return item;
        if (field === 'name') {
          return { ...item, name: rawValue };
        }
        const parsed = Number(rawValue.replace(',', '.'));
        const safeNum = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
        return { ...item, [field]: safeNum };
      })
    );
  }

  function addEmptyRow() {
    setItems((prev) => [
      ...prev,
      { localId: makeLocalId(), name: '', quantity: 1, price: 0 },
    ]);
  }

  function removeRow(localId: string) {
    setItems((prev) => prev.filter((item) => item.localId !== localId));
  }

  async function handleSaveTicket(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedFile || !fileDataUrl || !fileMimeType) {
      setError('Falta el archivo del ticket (RN-003).');
      return;
    }
    if (!selectedPayer) {
      setError('Elegí quién pagó el ticket para poder guardarlo (RN-004).');
      return;
    }

    const validItems = items.filter((it) => it.name.trim().length > 0);
    if (validItems.length === 0) {
      setError('Agregá al menos un producto con nombre antes de guardar.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const savedAttachment = await buildSavedAttachmentDataUrl(
        fileMimeType,
        fileDataUrl
      );

      const ticketId = await saveTicketWithItems(familyId, user, {
        storeName: storeName.trim() || 'Compra compartida',
        purchaseDate,
        payerUid: selectedPayer.uid,
        payerName: selectedPayer.displayName,
        declaredTotal,
        fileName: selectedFile.name,
        fileMimeType,
        items: validItems,
        attachment: savedAttachment,
      });

      void logFamilyActivity({
        user,
        familyId,
        action: 'ticket_uploaded',
        summary: `Cargó el ticket "${storeName.trim() || 'Compra compartida'}" por ${formatARS(declaredTotal)} (${validItems.length} ítems).`,
        ticketId,
      });

      onSaved(ticketId);
    } catch (err) {
      void logClientEvent({
        user,
        level: 'error',
        action: 'save_ticket',
        errorCode: 'SAVE_TICKET_ERROR',
        message:
          err instanceof Error
            ? err.message
            : 'No se pudo guardar el ticket.',
        familyId,
      });
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudo guardar el ticket. Intentá nuevamente.'
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="max-w-3xl mx-auto w-full space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={step === 'review' ? () => setStep('select') : onCancel}
            className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 flex items-center justify-center transition-colors shrink-0"
            aria-label="Volver"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 truncate">
              {step === 'select' ? 'Cargar nuevo ticket' : 'Revisar ítems leídos'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500">
              {step === 'select'
                ? 'Paso 1 de 2 · Foto o PDF y quién pagó'
                : 'Paso 2 de 2 · Verificá precios y corregí si hace falta'}
            </p>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {step === 'select' ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-7 space-y-7">
          {/* File Drop / Picker (RN-003) */}
          <div className="space-y-2.5">
            <label className="block text-sm font-semibold text-slate-900">
              1. Comprobante del ticket (foto o PDF)
            </label>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              onChange={(e) => handleFilePicked(e.target.files?.[0] ?? null)}
              className="hidden"
            />

            {!selectedFile ? (
              <div
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  void handleFilePicked(e.dataTransfer.files?.[0] ?? null);
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className="rounded-2xl border-2 border-dashed border-slate-300 hover:border-blue-600 bg-[#F5F7FA] hover:bg-blue-50/40 p-8 text-center cursor-pointer transition-colors space-y-3"
              >
                <div className="w-12 h-12 rounded-2xl bg-white border border-slate-200 text-blue-700 mx-auto flex items-center justify-center">
                  <Upload className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-slate-900">
                    Tocá para elegir una foto o PDF del ticket
                  </p>
                  <p className="text-xs text-slate-500">
                    JPG, PNG, WebP o PDF · Máximo 10 MB
                  </p>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-slate-200 bg-[#F5F7FA] p-4 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  {fileMimeType === 'application/pdf' ? (
                    <div className="w-12 h-12 rounded-xl bg-white border border-slate-200 text-blue-700 flex items-center justify-center shrink-0">
                      <FileText className="w-6 h-6" />
                    </div>
                  ) : (
                    <img
                      src={fileDataUrl ?? ''}
                      alt="Vista previa del ticket"
                      className="w-12 h-12 rounded-xl object-cover border border-slate-200 shrink-0 bg-white"
                    />
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 truncate">
                      {selectedFile.name}
                    </p>
                    <p className="text-xs text-slate-500">
                      {(selectedFile.size / 1024).toFixed(0)} KB · Listo para
                      leer
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Camera className="w-3.5 h-3.5" />
                  Cambiar
                </button>
              </div>
            )}
          </div>

          {/* Mandatory Payer Selector (RN-004) */}
          <div className="space-y-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <label className="block text-sm font-semibold text-slate-900">
                2. ¿Quién pagó este ticket?
              </label>
              <span className="text-xs text-slate-500">Obligatorio</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {members.map((member) => {
                const selected = payerUid === member.uid;
                return (
                  <button
                    key={member.uid}
                    type="button"
                    onClick={() => {
                      setPayerUid(member.uid);
                      setError(null);
                    }}
                    className={`min-h-[56px] p-3.5 rounded-xl border text-left flex items-center justify-between gap-3 transition-colors ${
                      selected
                        ? 'border-blue-700 bg-blue-50/70'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar
                        name={member.displayName}
                        photoURL={member.photoURL}
                        size="sm"
                        accent={selected}
                      />
                      <span className="text-sm font-medium text-slate-900 truncate">
                        {member.displayName}
                        {member.uid === user.uid ? ' (vos)' : ''}
                      </span>
                    </div>
                    <span
                      className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                        selected
                          ? 'bg-blue-700 border-blue-700 text-white'
                          : 'border-slate-300 bg-white'
                      }`}
                    >
                      {selected && <Check className="w-3 h-3" />}
                    </span>
                  </button>
                );
              })}
            </div>
            {!payerUid && (
              <p className="text-xs text-slate-500">
                Sin elegir quién pagó el ticket no se puede guardar ni calcular
                las transferencias.
              </p>
            )}
          </div>

          {/* Actions */}
          <div className="pt-2 flex flex-col sm:flex-row gap-3">
            <button
              type="button"
              onClick={handleAnalyzeReceipt}
              disabled={parsing || !selectedFile || !payerUid}
              className="flex-1 min-h-[48px] px-5 py-3 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              {parsing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Leyendo productos del ticket…
                </>
              ) : (
                'Leer ítems automáticamente'
              )}
            </button>

            <button
              type="button"
              onClick={handleContinueManual}
              disabled={parsing || !selectedFile || !payerUid}
              className="min-h-[48px] px-5 py-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-800 text-sm font-medium inline-flex items-center justify-center transition-colors whitespace-nowrap"
            >
              Cargar ítems a mano
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSaveTicket} className="space-y-5">
          {ocrNotice && (
            <div className="rounded-xl bg-blue-50 border border-blue-200 px-4 py-3 text-sm text-blue-900">
              {ocrNotice}
            </div>
          )}

          {/* Ticket Metadata Card */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-600">
                  Comercio
                </label>
                <input
                  type="text"
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                  maxLength={BLUEPRINT_LIMITS.STORE_NAME_MAX}
                  placeholder="Ej. Los Gemelos"
                  required
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-700"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-600">
                  Fecha de compra
                </label>
                <input
                  type="date"
                  value={purchaseDate}
                  onChange={(e) => setPurchaseDate(e.target.value)}
                  required
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-700"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-600">
                  Quién pagó
                </label>
                <select
                  value={payerUid}
                  onChange={(e) => setPayerUid(e.target.value)}
                  required
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-700"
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
                  Total impreso del ticket ($)
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  value={declaredTotalInput}
                  onChange={(e) => setDeclaredTotalInput(e.target.value)}
                  required
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 font-mono tabular-nums text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-700"
                />
              </div>
            </div>

            {/* RN-002 Live Reconciliation Check */}
            <div
              className={`rounded-xl p-3.5 border flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                hasDiscrepancy
                  ? 'bg-amber-50 border-amber-200 text-amber-950'
                  : 'bg-[#F5F7FA] border-slate-200 text-slate-800'
              }`}
            >
              <div className="flex items-start gap-2.5 text-sm">
                {hasDiscrepancy ? (
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                ) : (
                  <Check className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
                )}
                <div>
                  {hasDiscrepancy ? (
                    <p>
                      <span className="font-semibold">
                        Diferencia de {formatARS(Math.abs(discrepancy))}
                      </span>{' '}
                      ({discrepancy > 0 ? 'los ítems suman más' : 'los ítems suman menos'}{' '}
                      que el total). Podés corregirlo ahora o guardar igual.
                    </p>
                  ) : (
                    <p className="font-medium">
                      La suma de ítems coincide con el total del ticket.
                    </p>
                  )}
                </div>
              </div>
              <div className="font-mono tabular-nums text-xs sm:text-sm font-semibold whitespace-nowrap pl-6 sm:pl-0">
                Ítems: {formatARS(itemsSum)}
              </div>
            </div>
          </div>

          {/* Editable Items List */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-base font-bold text-slate-900">
                Productos ({items.length})
              </h2>
              <button
                type="button"
                onClick={addEmptyRow}
                className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Agregar ítem
              </button>
            </div>

            <div className="space-y-3">
              {items.map((item, idx) => (
                <div
                  key={item.localId}
                  className="grid grid-cols-12 gap-2 items-center pb-3 border-b border-slate-100 last:border-b-0 last:pb-0"
                >
                  <div className="col-span-12 sm:col-span-6">
                    <input
                      type="text"
                      value={item.name}
                      onChange={(e) =>
                        updateDraftItem(item.localId, 'name', e.target.value)
                      }
                      maxLength={BLUEPRINT_LIMITS.ITEM_NAME_MAX}
                      placeholder={`Producto ${idx + 1}`}
                      aria-label={`Nombre del producto ${idx + 1}`}
                      className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-700"
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <input
                      type="number"
                      inputMode="decimal"
                      step="any"
                      min="0.01"
                      value={item.quantity}
                      onChange={(e) =>
                        updateDraftItem(
                          item.localId,
                          'quantity',
                          e.target.value
                        )
                      }
                      aria-label="Cantidad"
                      placeholder="Cant."
                      className="w-full min-h-[44px] px-2.5 py-2 rounded-xl border border-slate-300 font-mono tabular-nums text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-700"
                    />
                  </div>
                  <div className="col-span-6 sm:col-span-3">
                    <input
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      min="0"
                      value={item.price}
                      onChange={(e) =>
                        updateDraftItem(item.localId, 'price', e.target.value)
                      }
                      aria-label="Precio total del ítem"
                      placeholder="Precio"
                      className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 font-mono tabular-nums text-sm text-slate-900 text-right focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-700"
                    />
                  </div>
                  <div className="col-span-2 sm:col-span-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() => removeRow(item.localId)}
                      aria-label="Eliminar ítem"
                      className="min-h-[44px] min-w-[44px] rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 flex items-center justify-center transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-3 pt-1">
            <button
              type="button"
              onClick={onCancel}
              disabled={saving}
              className="min-h-[48px] px-5 py-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-medium transition-colors whitespace-nowrap"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving || !selectedPayer}
              className="min-h-[48px] px-6 py-3 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              {saving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Guardando ticket…
                </>
              ) : (
                'Guardar y empezar a tildar'
              )}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
