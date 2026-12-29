# Fliga Security Specification (Phase 0 — Payload-First TDD)

## 1. Data Invariants

1. **Private Family Isolation:** Only verified Google users who have a member document at `/families/{familyId}/members/{uid}` may read or write family metadata, member lists, tickets, ticket items, or saved receipt attachments.
2. **Invite-Only Membership (H3 & RN-006):** A user cannot join an existing family without presenting an active `/familyInvites/{code}` pointing to that `familyId`. Document IDs in `/families/{familyId}/members/{uid}` match the user's `uid`, structurally preventing duplicate members.
3. **Mandatory Payer & File Type (RN-003 & RN-004):** Every ticket must have a valid `payerUid` belonging to `/families/{familyId}/members/{payerUid}` and a `fileMimeType` restricted strictly to `image/jpeg`, `image/png`, `image/webp`, or `application/pdf`.
4. **No PII Exposure:** No email addresses, phone numbers, or addresses are stored in shared family documents. User membership indexes live privately under `/users/{uid}/familyMemberships/{familyId}`.
5. **Strict Schema & Immutability:** Every write passes a dedicated `isValid*` helper enforcing exact keys (`hasAll` + `hasOnly`), string `.size()` bounds, numeric bounds, bounded arrays (`claimedBy.size() <= 20`), server timestamps (`request.time`), and immutable creator/uploader fields.
6. **Atomic Multi-Document Consistency:** Creating a family atomically creates the family, creator member doc, user membership index, and invite code. Joining a family atomically creates the member doc and user membership index.
7. **Payer Zero-Debt Enforcement (RN-007):** Documents in `/families/{familyId}/tickets/{ticketId}/debts/{memberUid}` strictly enforce `debtorUid != payerUid || amountOwed == 0` at the Firestore rules level.

## 2. The "Dirty Dozen" Adversarial Payloads

| # | Attack Vector | Target Path | Malicious Payload / Operation | Expected Result |
|---|---|---|---|---|
| 1 | Unauthenticated Read | `/families/fam_1` | `get` with `auth == null` | `PERMISSION_DENIED` |
| 2 | Unverified Email Spoof | `/families/fam_1` | `create` with `email_verified: false` | `PERMISSION_DENIED` |
| 3 | Cross-Family Snooping | `/families/fam_other/tickets/t1` | `get` by user not in `fam_other/members` | `PERMISSION_DENIED` |
| 4 | Invite Enumeration | `/familyInvites` | `list` query by signed-in user | `PERMISSION_DENIED` |
| 5 | Self-Assigned Creator Role | `/families/fam_1/members/attacker` | `create` with `role: "creator"` on another user's family | `PERMISSION_DENIED` |
| 6 | Join Without Active Invite | `/families/fam_1/members/attacker` | `create` with `inviteCodeUsed: "FAKE99"` | `PERMISSION_DENIED` |
| 7 | Shadow / Ghost Field Injection | `/families/fam_1/tickets/t1` | `create` with extra field `isAdminApproved: true` | `PERMISSION_DENIED` |
| 8 | Invalid File Type (RN-003 Bypass) | `/families/fam_1/tickets/t1` | `create` with `fileMimeType: "text/html"` | `PERMISSION_DENIED` |
| 9 | Missing/Fake Payer (RN-004 Bypass) | `/families/fam_1/tickets/t1` | `create` with `payerUid: "non_member_uid"` | `PERMISSION_DENIED` |
| 10 | Immutable Field Tampering | `/families/fam_1/tickets/t1` | `update` changing `uploadedByUid` or `createdAt` | `PERMISSION_DENIED` |
| 11 | Value & Array Poisoning | `/families/fam_1/tickets/t1/items/i1` | `update` setting `claimedBy` to 25 elements or `price: -500` | `PERMISSION_DENIED` |
| 12 | Path ID Poisoning | `/families/../../etc/passwd` or 300-char ID | `create` with invalid or oversized document ID | `PERMISSION_DENIED` |
