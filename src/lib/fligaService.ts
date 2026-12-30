import type { User } from 'firebase/auth';
import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  db,
  handleFirestoreError,
  OperationType,
} from './firebase';
import { calculateTicketSettlement } from './calculations';
import {
  ALLOWED_MIME_TYPES,
  BLUEPRINT_LIMITS,
  BLUEPRINT_PATTERNS,
  type AllowedMimeType,
  type DraftReceiptItem,
  type Family,
  type FamilyInvite,
  type FamilyMember,
  type TicketAttachment,
  type TicketDebt,
  type TicketItem,
} from '../types/fliga';

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateInviteCode(length = 8): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += INVITE_ALPHABET[bytes[i] % INVITE_ALPHABET.length];
  }
  return out;
}

export function normalizeInviteCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function safeDisplayName(user: User): string {
  const candidate = (user.displayName || user.email?.split('@')[0] || 'Integrante')
    .trim()
    .slice(0, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX);
  return candidate.length > 0 ? candidate : 'Integrante';
}

function safePhotoURL(user: User): string {
  return (user.photoURL || '').trim().slice(0, BLUEPRINT_LIMITS.PHOTO_URL_MAX);
}

/**
 * Ensures the signed-in Google user has a private profile document at /users/{uid}.
 */
export async function ensureUserProfile(user: User): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, path);
  const displayName = safeDisplayName(user);
  const photoURL = safePhotoURL(user);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const now = serverTimestamp();
      await setDoc(ref, {
        uid: user.uid,
        displayName,
        photoURL,
        createdAt: now,
        updatedAt: now,
      });
    } else {
      const current = snap.data() as {
        displayName?: string;
        photoURL?: string;
      };
      if (current.displayName !== displayName || current.photoURL !== photoURL) {
        await updateDoc(ref, {
          displayName,
          photoURL,
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * HU-004: Create a new family (RN-005: name is required).
 * Atomically writes family, creator member doc, user membership index, and active invite code.
 */
export async function createFamily(
  user: User,
  rawName: string
): Promise<{ familyId: string; inviteCode: string }> {
  const name = rawName.trim().slice(0, BLUEPRINT_LIMITS.FAMILY_NAME_MAX);
  if (!name) {
    throw new Error('Toda familia necesita un nombre (RN-005).');
  }

  const familyRef = doc(collection(db, 'families'));
  const familyId = familyRef.id;
  const inviteCode = generateInviteCode(8);
  const now = serverTimestamp();

  const batch = writeBatch(db);

  batch.set(familyRef, {
    name,
    createdBy: user.uid,
    inviteCode,
    createdAt: now,
    updatedAt: now,
  });

  batch.set(doc(db, 'families', familyId, 'members', user.uid), {
    uid: user.uid,
    displayName: safeDisplayName(user),
    photoURL: safePhotoURL(user),
    role: 'creator',
    inviteCodeUsed: inviteCode,
    joinedAt: now,
  });

  batch.set(doc(db, 'users', user.uid, 'familyMemberships', familyId), {
    familyId,
    familyName: name,
    role: 'creator',
    joinedAt: now,
  });

  batch.set(doc(db, 'familyInvites', inviteCode), {
    code: inviteCode,
    familyId,
    familyName: name,
    createdBy: user.uid,
    active: true,
    createdAt: now,
  });

  try {
    await batch.commit();
    return { familyId, inviteCode };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `families/${familyId}`);
  }
}

/**
 * Look up an invite by exact code (never lists all invites).
 */
export async function lookupFamilyInvite(
  rawCode: string
): Promise<FamilyInvite | null> {
  const code = normalizeInviteCode(rawCode);
  if (!BLUEPRINT_PATTERNS.INVITE_CODE.test(code)) {
    return null;
  }

  const path = `familyInvites/${code}`;
  try {
    const snap = await getDoc(doc(db, 'familyInvites', code));
    if (!snap.exists()) return null;
    const data = snap.data() as FamilyInvite;
    if (!data.active) return null;
    return data;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

/**
 * HU-005 & H3: Join a family via invite code/link using Google account.
 * Enforces RN-006 (no duplicate members in the same family).
 */
export async function joinFamilyByInviteCode(
  user: User,
  rawCode: string
): Promise<{ familyId: string; familyName: string; alreadyMember: boolean }> {
  const code = normalizeInviteCode(rawCode);
  if (!BLUEPRINT_PATTERNS.INVITE_CODE.test(code)) {
    throw new Error('El código de invitación no tiene un formato válido.');
  }

  const invite = await lookupFamilyInvite(code);
  if (!invite || !invite.active) {
    throw new Error('Ese código de invitación no existe o ya fue revocado.');
  }

  const membershipRef = doc(
    db,
    'users',
    user.uid,
    'familyMemberships',
    invite.familyId
  );

  try {
    const existingMembership = await getDoc(membershipRef);
    if (existingMembership.exists()) {
      return {
        familyId: invite.familyId,
        familyName: invite.familyName,
        alreadyMember: true,
      };
    }
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.GET,
      `users/${user.uid}/familyMemberships/${invite.familyId}`
    );
  }

  const now = serverTimestamp();
  const batch = writeBatch(db);

  batch.set(doc(db, 'families', invite.familyId, 'members', user.uid), {
    uid: user.uid,
    displayName: safeDisplayName(user),
    photoURL: safePhotoURL(user),
    role: 'member',
    inviteCodeUsed: invite.code,
    joinedAt: now,
  });

  batch.set(membershipRef, {
    familyId: invite.familyId,
    familyName: invite.familyName.slice(0, BLUEPRINT_LIMITS.FAMILY_NAME_MAX),
    role: 'member',
    joinedAt: now,
  });

  try {
    await batch.commit();
    return {
      familyId: invite.familyId,
      familyName: invite.familyName,
      alreadyMember: false,
    };
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `families/${invite.familyId}/members/${user.uid}`
    );
  }
}

/**
 * Removes a stale membership index entry under /users/{uid}/familyMemberships/{familyId}
 * when the underlying family or member document no longer exists.
 */
export async function removeOrphanedFamilyMembership(
  uid: string,
  familyId: string
): Promise<void> {
  const path = `users/${uid}/familyMemberships/${familyId}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (error) {
    console.warn('Could not clean up stale family membership:', path, error);
  }
}

/**
 * Rotate family invite code (creator-only). Revokes previous code terminally.
 */
export async function rotateFamilyInviteCode(
  family: Family,
  user: User
): Promise<string> {
  const newCode = generateInviteCode(8);
  const now = serverTimestamp();
  const batch = writeBatch(db);

  batch.update(doc(db, 'familyInvites', family.inviteCode), {
    active: false,
  });

  batch.set(doc(db, 'familyInvites', newCode), {
    code: newCode,
    familyId: family.id,
    familyName: family.name.slice(0, BLUEPRINT_LIMITS.FAMILY_NAME_MAX),
    createdBy: user.uid,
    active: true,
    createdAt: now,
  });

  batch.update(doc(db, 'families', family.id), {
    inviteCode: newCode,
    updatedAt: now,
  });

  try {
    await batch.commit();
    return newCode;
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `families/${family.id}`
    );
  }
}

export interface SaveTicketPayload {
  storeName: string;
  purchaseDate: string;
  payerUid: string;
  payerName: string;
  declaredTotal: number;
  fileName: string;
  fileMimeType: AllowedMimeType;
  items: DraftReceiptItem[];
  attachment: { dataUrl: string; mimeType: AllowedMimeType } | null;
}

/**
 * HU-003 & HU-002: Save a new receipt, all its line items, and preserved copy atomically.
 * Strictly enforces RN-003 (photo/PDF) and RN-004 (mandatory payer).
 */
export async function saveTicketWithItems(
  familyId: string,
  user: User,
  payload: SaveTicketPayload
): Promise<string> {
  if (!payload.payerUid || !BLUEPRINT_PATTERNS.ID.test(payload.payerUid)) {
    throw new Error('Tenés que elegir quién pagó el ticket para poder guardarlo (RN-004).');
  }
  if (!(ALLOWED_MIME_TYPES as readonly string[]).includes(payload.fileMimeType)) {
    throw new Error('El comprobante debe ser una imagen o un PDF (RN-003).');
  }

  const sanitizedItems = payload.items
    .map((item) => ({
      name: item.name.trim().slice(0, BLUEPRINT_LIMITS.ITEM_NAME_MAX),
      quantity:
        Number.isFinite(item.quantity) && item.quantity > 0
          ? Math.min(item.quantity, BLUEPRINT_LIMITS.ITEM_QTY_MAX)
          : 1,
      price:
        Number.isFinite(item.price) && item.price >= 0
          ? Math.min(Math.round(item.price * 100) / 100, BLUEPRINT_LIMITS.ITEM_PRICE_MAX)
          : 0,
    }))
    .filter((item) => item.name.length > 0)
    .slice(0, BLUEPRINT_LIMITS.TICKET_ITEMS_MAX);

  const ticketRef = doc(collection(db, 'families', familyId, 'tickets'));
  const ticketId = ticketRef.id;
  const now = serverTimestamp();

  const safeStore =
    payload.storeName.trim().slice(0, BLUEPRINT_LIMITS.STORE_NAME_MAX) ||
    'Compra compartida';
  const safeDate =
    payload.purchaseDate.trim().slice(0, BLUEPRINT_LIMITS.PURCHASE_DATE_MAX) ||
    new Date().toISOString().slice(0, 10);
  const safeFileName =
    payload.fileName.trim().slice(0, BLUEPRINT_LIMITS.FILE_NAME_MAX) ||
    'ticket.jpg';
  const safeDeclared = Number.isFinite(payload.declaredTotal)
    ? Math.max(
        0,
        Math.min(
          Math.round(payload.declaredTotal * 100) / 100,
          BLUEPRINT_LIMITS.TICKET_TOTAL_MAX
        )
      )
    : 0;

  const hasValidAttachment = Boolean(
    payload.attachment &&
      payload.attachment.dataUrl.length >= 20 &&
      payload.attachment.dataUrl.length <= BLUEPRINT_LIMITS.ATTACHMENT_DATA_URL_MAX
  );

  // Batch 1: Create ticket + optional receipt copy (keeps rule lookups minimal)
  const headerBatch = writeBatch(db);

  headerBatch.set(ticketRef, {
    storeName: safeStore,
    purchaseDate: safeDate,
    payerUid: payload.payerUid,
    payerName:
      payload.payerName.trim().slice(0, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX) ||
      'Integrante',
    declaredTotal: safeDeclared,
    uploadedByUid: user.uid,
    uploadedByName: safeDisplayName(user),
    fileName: safeFileName,
    fileMimeType: payload.fileMimeType,
    hasAttachment: hasValidAttachment,
    itemCount: sanitizedItems.length,
    createdAt: now,
    updatedAt: now,
  });

  if (hasValidAttachment && payload.attachment) {
    const attRef = doc(
      db,
      'families',
      familyId,
      'tickets',
      ticketId,
      'attachments',
      'receipt'
    );
    headerBatch.set(attRef, {
      mimeType: payload.attachment.mimeType,
      dataUrl: payload.attachment.dataUrl,
      fileName: safeFileName,
      uploadedByUid: user.uid,
      createdAt: now,
    });
  }

  try {
    await headerBatch.commit();

    // Batches 2..N: Write line items in chunks of 5 so large supermarket receipts
    // never hit Firestore's per-batch security-rule lookup cap.
    const CHUNK_SIZE = 5;
    for (let start = 0; start < sanitizedItems.length; start += CHUNK_SIZE) {
      const chunk = sanitizedItems.slice(start, start + CHUNK_SIZE);
      const itemBatch = writeBatch(db);
      const chunkNow = serverTimestamp();
      chunk.forEach((item, offset) => {
        const itemRef = doc(
          collection(db, 'families', familyId, 'tickets', ticketId, 'items')
        );
        itemBatch.set(itemRef, {
          name: item.name,
          quantity: item.quantity,
          price: item.price,
          claimedBy: [],
          orderIndex: start + offset,
          createdAt: chunkNow,
          updatedAt: chunkNow,
        });
      });
      await itemBatch.commit();
    }

    return ticketId;
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `families/${familyId}/tickets/${ticketId}`
    );
  }
}

/**
 * HU-001: Toggle the current user's claim on a receipt item.
 */
export async function toggleItemClaim(
  familyId: string,
  ticketId: string,
  itemId: string,
  uid: string,
  currentlyClaimed: boolean
): Promise<void> {
  const path = `families/${familyId}/tickets/${ticketId}/items/${itemId}`;
  try {
    await updateDoc(doc(db, path), {
      claimedBy: currentlyClaimed ? arrayRemove(uid) : arrayUnion(uid),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * HU-002 / RN-002: Manually edit a line item's name, quantity, or price.
 */
export async function updateTicketItem(
  familyId: string,
  ticketId: string,
  itemId: string,
  updates: { name: string; quantity: number; price: number }
): Promise<void> {
  const name = updates.name.trim().slice(0, BLUEPRINT_LIMITS.ITEM_NAME_MAX);
  if (!name) throw new Error('El nombre del producto no puede quedar vacío.');

  const quantity = Math.max(
    0.01,
    Math.min(updates.quantity || 1, BLUEPRINT_LIMITS.ITEM_QTY_MAX)
  );
  const price = Math.max(
    0,
    Math.min(Math.round((updates.price || 0) * 100) / 100, BLUEPRINT_LIMITS.ITEM_PRICE_MAX)
  );

  const path = `families/${familyId}/tickets/${ticketId}/items/${itemId}`;
  try {
    await updateDoc(doc(db, path), {
      name,
      quantity,
      price,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * HU-002 / H5: Add a new item to an existing ticket manually.
 */
export async function addTicketItem(
  familyId: string,
  ticketId: string,
  item: { name: string; quantity: number; price: number },
  nextOrderIndex: number,
  currentItemCount: number
): Promise<void> {
  const name = item.name.trim().slice(0, BLUEPRINT_LIMITS.ITEM_NAME_MAX);
  if (!name) throw new Error('Ingresá el nombre del producto.');

  const quantity = Math.max(
    0.01,
    Math.min(item.quantity || 1, BLUEPRINT_LIMITS.ITEM_QTY_MAX)
  );
  const price = Math.max(
    0,
    Math.min(Math.round((item.price || 0) * 100) / 100, BLUEPRINT_LIMITS.ITEM_PRICE_MAX)
  );

  const now = serverTimestamp();
  const batch = writeBatch(db);
  const itemRef = doc(
    collection(db, 'families', familyId, 'tickets', ticketId, 'items')
  );
  batch.set(itemRef, {
    name,
    quantity,
    price,
    claimedBy: [],
    orderIndex: nextOrderIndex,
    createdAt: now,
    updatedAt: now,
  });
  batch.update(doc(db, 'families', familyId, 'tickets', ticketId), {
    itemCount: Math.min(BLUEPRINT_LIMITS.TICKET_ITEMS_MAX, currentItemCount + 1),
    updatedAt: now,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `families/${familyId}/tickets/${ticketId}/items`
    );
  }
}

/**
 * HU-002: Remove a wrong or duplicate line item.
 */
export async function deleteTicketItem(
  familyId: string,
  ticketId: string,
  itemId: string,
  currentItemCount: number
): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(
    doc(db, 'families', familyId, 'tickets', ticketId, 'items', itemId)
  );
  batch.update(doc(db, 'families', familyId, 'tickets', ticketId), {
    itemCount: Math.max(0, currentItemCount - 1),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.DELETE,
      `families/${familyId}/tickets/${ticketId}/items/${itemId}`
    );
  }
}

/**
 * HU-002 / RN-002: Update ticket metadata (store, date, declared total, or payer).
 */
export async function updateTicketMeta(
  familyId: string,
  ticketId: string,
  updates: {
    storeName: string;
    purchaseDate: string;
    declaredTotal: number;
    payerUid: string;
    payerName: string;
  }
): Promise<void> {
  const storeName =
    updates.storeName.trim().slice(0, BLUEPRINT_LIMITS.STORE_NAME_MAX) ||
    'Compra compartida';
  const purchaseDate =
    updates.purchaseDate.trim().slice(0, BLUEPRINT_LIMITS.PURCHASE_DATE_MAX) ||
    new Date().toISOString().slice(0, 10);
  const declaredTotal = Math.max(
    0,
    Math.min(
      Math.round((updates.declaredTotal || 0) * 100) / 100,
      BLUEPRINT_LIMITS.TICKET_TOTAL_MAX
    )
  );
  const path = `families/${familyId}/tickets/${ticketId}`;

  try {
    await updateDoc(doc(db, path), {
      storeName,
      purchaseDate,
      declaredTotal,
      payerUid: updates.payerUid,
      payerName:
        updates.payerName.trim().slice(0, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX) ||
        'Integrante',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * HU-006 & RN-007: Persist recalculated per-member debts under
 * /families/{familyId}/tickets/{ticketId}/debts/{memberUid}, skipping no-op writes.
 */
export async function syncTicketDebts(
  familyId: string,
  ticketId: string,
  payerUid: string,
  payerName: string,
  declaredTotal: number,
  items: TicketItem[],
  members: FamilyMember[],
  existingDebts: TicketDebt[]
): Promise<void> {
  const summary = calculateTicketSettlement(
    items,
    members,
    payerUid,
    declaredTotal
  );
  const existingByUid = new Map<string, TicketDebt>();
  for (const d of existingDebts) {
    existingByUid.set(d.debtorUid, d);
  }

  const safePayerName = payerName
    .trim()
    .slice(0, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX);

  const memberUidSet = new Set(members.map((m) => m.uid));
  const changed = summary.settlements.filter((s) => {
    if (!memberUidSet.has(s.uid)) return false;
    const prev = existingByUid.get(s.uid);
    const amountOwed = s.isPayer ? 0 : s.debtToPayer;
    const ownConsumption = s.isPayer ? s.totalClaimed : 0;
    const claimedItemCount = s.claimedItems.length;
    if (!prev) {
      return amountOwed > 0 || ownConsumption > 0 || claimedItemCount > 0;
    }
    return (
      prev.amountOwed !== amountOwed ||
      prev.ownConsumption !== ownConsumption ||
      prev.claimedItemCount !== claimedItemCount ||
      prev.payerUid !== payerUid ||
      prev.payerName !== safePayerName ||
      prev.debtorName !== s.displayName
    );
  });

  if (changed.length === 0) return;

  try {
    const CHUNK_SIZE = 5;
    for (let start = 0; start < changed.length; start += CHUNK_SIZE) {
      const chunk = changed.slice(start, start + CHUNK_SIZE);
      const batch = writeBatch(db);
      const now = serverTimestamp();

      for (const s of chunk) {
        const debtRef = doc(
          db,
          'families',
          familyId,
          'tickets',
          ticketId,
          'debts',
          s.uid
        );
        batch.set(debtRef, {
          ticketId,
          debtorUid: s.uid,
          debtorName: s.displayName
            .trim()
            .slice(0, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX),
          payerUid,
          payerName: safePayerName,
          amountOwed: s.isPayer ? 0 : s.debtToPayer,
          ownConsumption: s.isPayer ? s.totalClaimed : 0,
          claimedItemCount: s.claimedItems.length,
          updatedAt: now,
        });
      }

      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `families/${familyId}/tickets/${ticketId}/debts`
    );
  }
}

/**
 * Delete a ticket along with its items, debts, and attachment copy.
 */
export async function deleteTicket(
  familyId: string,
  ticketId: string,
  itemIds: string[],
  hasAttachment: boolean,
  debtMemberUids: string[] = []
): Promise<void> {
  try {
    const CHUNK_SIZE = 5;
    for (let start = 0; start < itemIds.length; start += CHUNK_SIZE) {
      const chunk = itemIds.slice(start, start + CHUNK_SIZE);
      const itemBatch = writeBatch(db);
      for (const itemId of chunk) {
        itemBatch.delete(
          doc(db, 'families', familyId, 'tickets', ticketId, 'items', itemId)
        );
      }
      await itemBatch.commit();
    }

    const DEBT_CHUNK_SIZE = 3;
    for (let start = 0; start < debtMemberUids.length; start += DEBT_CHUNK_SIZE) {
      const chunk = debtMemberUids.slice(start, start + DEBT_CHUNK_SIZE);
      const debtBatch = writeBatch(db);
      for (const memberUid of chunk) {
        debtBatch.delete(
          doc(db, 'families', familyId, 'tickets', ticketId, 'debts', memberUid)
        );
      }
      await debtBatch.commit();
    }

    const finalBatch = writeBatch(db);
    if (hasAttachment) {
      finalBatch.delete(
        doc(db, 'families', familyId, 'tickets', ticketId, 'attachments', 'receipt')
      );
    }
    finalBatch.delete(doc(db, 'families', familyId, 'tickets', ticketId));
    await finalBatch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.DELETE,
      `families/${familyId}/tickets/${ticketId}`
    );
  }
}

/**
 * Fetch preserved receipt attachment copy on-demand.
 */
export async function loadTicketAttachment(
  familyId: string,
  ticketId: string
): Promise<TicketAttachment | null> {
  const path = `families/${familyId}/tickets/${ticketId}/attachments/receipt`;
  try {
    const snap = await getDoc(doc(db, path));
    if (!snap.exists()) return null;
    return snap.data() as TicketAttachment;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}
