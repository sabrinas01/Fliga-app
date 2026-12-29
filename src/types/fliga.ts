import type { Timestamp } from 'firebase/firestore';

export const ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;

export type AllowedMimeType = (typeof ALLOWED_MIME_TYPES)[number];

// Verbatim constants synched with firebase-blueprint.json & firestore.rules
export const BLUEPRINT_LIMITS = {
  ID_MAX: 128,
  FAMILY_NAME_MAX: 80,
  DISPLAY_NAME_MAX: 80,
  PHOTO_URL_MAX: 500,
  INVITE_CODE_MIN: 6,
  INVITE_CODE_MAX: 12,
  STORE_NAME_MAX: 100,
  PURCHASE_DATE_MAX: 32,
  FILE_NAME_MAX: 160,
  ITEM_NAME_MAX: 140,
  ITEM_QTY_MAX: 1000,
  ITEM_PRICE_MAX: 50_000_000,
  TICKET_TOTAL_MAX: 100_000_000,
  TICKET_ITEMS_MAX: 300,
  CLAIMED_BY_MAX: 20,
  ATTACHMENT_DATA_URL_MAX: 750_000,
} as const;

export const BLUEPRINT_PATTERNS = {
  ID: /^[a-zA-Z0-9_-]+$/,
  INVITE_CODE: /^[A-Z0-9]{6,12}$/,
} as const;

export type MemberRole = 'creator' | 'member';

export interface FamilyMembership {
  familyId: string;
  familyName: string;
  role: MemberRole;
  joinedAt: Timestamp | null;
}

export interface FamilyInvite {
  code: string;
  familyId: string;
  familyName: string;
  createdBy: string;
  active: boolean;
  createdAt: Timestamp | null;
}

export interface Family {
  id: string;
  name: string;
  createdBy: string;
  inviteCode: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface FamilyMember {
  uid: string;
  displayName: string;
  photoURL: string;
  role: MemberRole;
  inviteCodeUsed: string;
  joinedAt: Timestamp | null;
}

export interface Ticket {
  id: string;
  storeName: string;
  purchaseDate: string;
  payerUid: string;
  payerName: string;
  declaredTotal: number;
  uploadedByUid: string;
  uploadedByName: string;
  fileName: string;
  fileMimeType: AllowedMimeType;
  hasAttachment: boolean;
  itemCount: number;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface TicketItem {
  id: string;
  name: string;
  quantity: number;
  price: number;
  claimedBy: string[];
  orderIndex: number;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface TicketAttachment {
  mimeType: AllowedMimeType;
  dataUrl: string;
  fileName: string;
  uploadedByUid: string;
  createdAt: Timestamp | null;
}

export interface TicketDebt {
  ticketId: string;
  debtorUid: string;
  debtorName: string;
  payerUid: string;
  payerName: string;
  amountOwed: number;
  ownConsumption: number;
  claimedItemCount: number;
  updatedAt: Timestamp | null;
}

export interface DraftReceiptItem {
  localId: string;
  name: string;
  quantity: number;
  price: number;
}

export interface ParsedReceiptResult {
  storeName: string;
  purchaseDate: string;
  declaredTotal: number;
  readable: boolean;
  notes: string;
  items: { name: string; quantity: number; price: number }[];
}

export type AppLogLevel = 'error' | 'warning' | 'info';
export type AppLogSource = 'server' | 'client';

export interface AppLogEntry {
  id: string;
  level: AppLogLevel;
  source: AppLogSource;
  action: string;
  errorCode: string;
  message: string;
  userUid: string;
  userName: string;
  familyId: string;
  metadata: string;
  createdAt: Timestamp | null;
}

export interface FamilyActivityEntry {
  id: string;
  action: string;
  summary: string;
  actorUid: string;
  actorName: string;
  ticketId: string;
  createdAt: Timestamp | null;
}

export const GLOBAL_ADMIN_EMAIL = 'sansoc.sabrina@gmail.com';
export const LOG_LIMITS = {
  ACTION_MAX: 100,
  ERROR_CODE_MAX: 64,
  MESSAGE_MAX: 1000,
  METADATA_MAX: 2000,
  ACTIVITY_ACTION_MAX: 64,
  ACTIVITY_SUMMARY_MAX: 300,
} as const;
