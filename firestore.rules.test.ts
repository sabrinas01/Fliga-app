/**
 * Fliga Firestore Security Rules Specification Tests (Phase 0 TDD)
 * Verifies that all "Dirty Dozen" adversarial payloads are rejected with PERMISSION_DENIED.
 * Intended to run against the Firebase Firestore Emulator with @firebase/rules-unit-testing.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  path: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  auth: { uid: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_PAYLOADS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated family read',
    path: 'families/fam_1',
    operation: 'get',
    auth: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Unverified email family creation',
    path: 'families/fam_unverified',
    operation: 'create',
    auth: { uid: 'user_unverified', email_verified: false },
    payload: {
      name: 'Familia Test',
      createdBy: 'user_unverified',
      inviteCode: 'ABC123',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Cross-family ticket snooping',
    path: 'families/fam_private/tickets/ticket_1',
    operation: 'get',
    auth: { uid: 'outsider_uid', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Blanket list query on familyInvites',
    path: 'familyInvites',
    operation: 'list',
    auth: { uid: 'user_a', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Self-assigned creator privilege escalation',
    path: 'families/fam_1/members/attacker_uid',
    operation: 'create',
    auth: { uid: 'attacker_uid', email_verified: true },
    payload: {
      uid: 'attacker_uid',
      displayName: 'Attacker',
      photoURL: '',
      role: 'creator',
      inviteCodeUsed: 'ABC123',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Join family without valid active invite code',
    path: 'families/fam_1/members/attacker_uid',
    operation: 'create',
    auth: { uid: 'attacker_uid', email_verified: true },
    payload: {
      uid: 'attacker_uid',
      displayName: 'Attacker',
      photoURL: '',
      role: 'member',
      inviteCodeUsed: 'FAKE99',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Shadow ghost field injection on ticket create',
    path: 'families/fam_1/tickets/ticket_ghost',
    operation: 'create',
    auth: { uid: 'member_a', email_verified: true },
    payload: {
      storeName: 'Los Gemelos',
      purchaseDate: '2026-12-29',
      payerUid: 'member_a',
      payerName: 'Sabri',
      declaredTotal: 15000,
      uploadedByUid: 'member_a',
      uploadedByName: 'Sabri',
      fileName: 'ticket.jpg',
      fileMimeType: 'image/jpeg',
      hasAttachment: false,
      itemCount: 1,
      ghostAdminFlag: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Disallowed file MIME type (RN-003)',
    path: 'families/fam_1/tickets/ticket_badmime',
    operation: 'create',
    auth: { uid: 'member_a', email_verified: true },
    payload: {
      storeName: 'Los Gemelos',
      purchaseDate: '2026-12-29',
      payerUid: 'member_a',
      payerName: 'Sabri',
      declaredTotal: 15000,
      uploadedByUid: 'member_a',
      uploadedByName: 'Sabri',
      fileName: 'payload.html',
      fileMimeType: 'text/html',
      hasAttachment: false,
      itemCount: 0,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Non-member payerUid (RN-004)',
    path: 'families/fam_1/tickets/ticket_badpayer',
    operation: 'create',
    auth: { uid: 'member_a', email_verified: true },
    payload: {
      storeName: 'Los Gemelos',
      purchaseDate: '2026-12-29',
      payerUid: 'stranger_uid',
      payerName: 'Desconocido',
      declaredTotal: 15000,
      uploadedByUid: 'member_a',
      uploadedByName: 'Sabri',
      fileName: 'ticket.pdf',
      fileMimeType: 'application/pdf',
      hasAttachment: false,
      itemCount: 0,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Immutable uploadedByUid tampering on ticket update',
    path: 'families/fam_1/tickets/ticket_1',
    operation: 'update',
    auth: { uid: 'member_a', email_verified: true },
    payload: {
      uploadedByUid: 'member_b',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Array overflow and negative price poisoning on TicketItem',
    path: 'families/fam_1/tickets/ticket_1/items/item_1',
    operation: 'update',
    auth: { uid: 'member_a', email_verified: true },
    payload: {
      price: -500,
      claimedBy: Array.from({ length: 25 }, (_, i) => `uid_${i}`),
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Oversized document ID poisoning',
    path: `families/${'a'.repeat(300)}`,
    operation: 'create',
    auth: { uid: 'member_a', email_verified: true },
    payload: {
      name: 'Oversized ID Family',
      createdBy: 'member_a',
      inviteCode: 'XYZ789',
    },
    expected: 'PERMISSION_DENIED',
  },
];
