# Security Specification — Noi Doi Firestore Sync

## 1. Data Invariants
1. A `/couples/{pairCode}` room can only be read by its creator (`ownerUid`) or paired partner (`partnerUid`). Unauthenticated users or non-members receive `PERMISSION_DENIED`.
2. Listing `/couples` is strictly forbidden so pairing codes cannot be enumerated or scraped.
3. Joining a couple room (`update` with `partnerUid`) is allowed ONLY when `existing().partnerUid == ''` and the incoming `partnerUid == request.auth.uid`, preserving `ownerUid`, `pairCode`, and `createdAt`.
4. All subcollections (`secretChallenges`, `coupons`, `history`, `fantasyVotes`) enforce the Master Gate (`isCoupleMember(pairCode)`), checking `ownerUid` or `partnerUid` on the parent `/couples/{pairCode}` document.
5. `authorUid` / `updatedBy` on creates must strictly equal `request.auth.uid`.
6. Terminal statuses (`status == 'dismissed'` on secrets, `status == 'redeemed'` on coupons) cannot be overwritten back into active states.
7. All timestamps (`createdAt`, `updatedAt`) must equal `request.time`.
8. All strings enforce `.size()` limits, all document IDs match `^[a-zA-Z0-9_-]+$`, and all writes enforce `hasAll` + `hasOnly` / `affectedKeys().hasOnly(...)`.

## 2. Dirty Dozen Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. Unauthenticated read/write on `/couples/ND1234`.
2. Listing `/couples` collection to discover active pairing codes.
3. Creating `/couples/ND1234` with forged `ownerUid != request.auth.uid`.
4. Creating `/couples/ND1234` with a pre-filled `partnerUid` or extra shadow field `isAdmin: true`.
5. Third-party user attempting to join an already paired `/couples/ND1234` where `partnerUid != ''`.
6. Non-member reading or listing `/couples/ND1234/secretChallenges`.
7. Creating a secret challenge with `authorUid` spoofed to partner's UID.
8. Injecting a 10KB string into `pairCode` or `secretId` path IDs.
9. Shadow update adding `extraField: "hack"` on `/couples/ND1234/coupons/{id}`.
10. Re-opening a redeemed coupon (`status: 'redeemed'` -> `status: 'available'`).
11. Spoofing client timestamp `createdAt` different from `request.time`.
12. Unverified email auth token (`email_verified == false`) attempting read/write.
