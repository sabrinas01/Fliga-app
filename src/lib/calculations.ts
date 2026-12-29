import type { FamilyMember, TicketItem } from '../types/fliga';

export interface ClaimedItemDetail {
  itemId: string;
  itemName: string;
  quantity: number;
  fullPrice: number;
  sharePrice: number;
  sharedWithCount: number;
}

export interface MemberSettlement {
  uid: string;
  displayName: string;
  photoURL: string;
  isPayer: boolean;
  /** Total cost of items claimed by this member (including equal shares). */
  totalClaimed: number;
  /** Amount owed to the payer. Always 0 for the payer (RN-007). */
  debtToPayer: number;
  claimedItems: ClaimedItemDetail[];
}

export interface TicketCalculationSummary {
  itemsSum: number;
  declaredTotal: number;
  /** itemsSum - declaredTotal */
  difference: number;
  hasDiscrepancy: boolean;
  unclaimedItems: TicketItem[];
  unclaimedTotal: number;
  claimedTotal: number;
  totalOwedToPayer: number;
  payerOwnTotal: number;
  settlements: MemberSettlement[];
}

export function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Pure business-rule calculation engine for Fliga MVP:
 * - RN-001: An item claimed by multiple members splits equally (price / claimedBy.length).
 * - RN-002: Compares sum of items against declared ticket total without blocking check-off.
 * - RN-007: Items claimed by the payer generate $0 debt.
 */
export function calculateTicketSettlement(
  items: TicketItem[],
  members: FamilyMember[],
  payerUid: string,
  declaredTotal: number
): TicketCalculationSummary {
  const memberMap = new Map<string, MemberSettlement>();

  for (const m of members) {
    memberMap.set(m.uid, {
      uid: m.uid,
      displayName: m.displayName,
      photoURL: m.photoURL,
      isPayer: m.uid === payerUid,
      totalClaimed: 0,
      debtToPayer: 0,
      claimedItems: [],
    });
  }

  let itemsSum = 0;
  let unclaimedTotal = 0;
  const unclaimedItems: TicketItem[] = [];

  for (const item of items) {
    const price = Number.isFinite(item.price) ? item.price : 0;
    itemsSum += price;

    const claimers = Array.isArray(item.claimedBy) ? item.claimedBy : [];
    if (claimers.length === 0) {
      unclaimedItems.push(item);
      unclaimedTotal += price;
      continue;
    }

    // RN-001: Divide equally among everyone who checked this item
    const sharePrice = price / claimers.length;

    for (const uid of claimers) {
      if (!memberMap.has(uid)) {
        memberMap.set(uid, {
          uid,
          displayName: 'Integrante',
          photoURL: '',
          isPayer: uid === payerUid,
          totalClaimed: 0,
          debtToPayer: 0,
          claimedItems: [],
        });
      }
      const entry = memberMap.get(uid)!;
      entry.totalClaimed += sharePrice;
      entry.claimedItems.push({
        itemId: item.id,
        itemName: item.name,
        quantity: item.quantity,
        fullPrice: price,
        sharePrice: roundCurrency(sharePrice),
        sharedWithCount: claimers.length,
      });
    }
  }

  let totalOwedToPayer = 0;
  let payerOwnTotal = 0;

  const settlements = Array.from(memberMap.values()).map((entry) => {
    const roundedTotal = roundCurrency(entry.totalClaimed);
    // RN-007: What the payer checks off never creates debt
    const debtToPayer = entry.isPayer ? 0 : roundedTotal;
    if (entry.isPayer) {
      payerOwnTotal = roundedTotal;
    } else {
      totalOwedToPayer += debtToPayer;
    }
    return {
      ...entry,
      totalClaimed: roundedTotal,
      debtToPayer,
    };
  });

  // Sort: debtors with highest amount first, then others, payer at the end
  settlements.sort((a, b) => {
    if (a.isPayer !== b.isPayer) return a.isPayer ? 1 : -1;
    if (b.debtToPayer !== a.debtToPayer) return b.debtToPayer - a.debtToPayer;
    return a.displayName.localeCompare(b.displayName, 'es');
  });

  const roundedItemsSum = roundCurrency(itemsSum);
  const roundedDeclared = roundCurrency(declaredTotal);
  const difference = roundCurrency(roundedItemsSum - roundedDeclared);
  const hasDiscrepancy = Math.abs(difference) >= 1;

  return {
    itemsSum: roundedItemsSum,
    declaredTotal: roundedDeclared,
    difference,
    hasDiscrepancy,
    unclaimedItems,
    unclaimedTotal: roundCurrency(unclaimedTotal),
    claimedTotal: roundCurrency(itemsSum - unclaimedTotal),
    totalOwedToPayer: roundCurrency(totalOwedToPayer),
    payerOwnTotal: roundCurrency(payerOwnTotal),
    settlements,
  };
}

export function formatARS(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    minimumFractionDigits: safe % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(safe);
}

export function formatShortDate(dateStr: string): string {
  if (!dateStr) return 'Sin fecha';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr);
  if (!match) return dateStr;
  const [, y, m, d] = match;
  const date = new Date(Number(y), Number(m) - 1, Number(d));
  return new Intl.DateTimeFormat('es-AR', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}
