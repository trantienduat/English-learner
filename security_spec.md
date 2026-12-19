# LingoStep Firestore Security Specification

## 1. Data Invariants
1. **Strict Ownership**: Every document in `/users/{userId}`, `/users/{userId}/savedWords/{wordId}`, and `/users/{userId}/lessonAttempts/{attemptId}` is private to `userId == request.auth.uid` with a verified email (`request.auth.token.email_verified == true`).
2. **Master Gate**: A `savedWords` or `lessonAttempts` document cannot be created or accessed unless the parent `/users/{userId}` document exists.
3. **No Shadow Fields**: Exact `keys().hasAll(...)` + `keys().hasOnly(...)` on create and action-scoped `affectedKeys().hasOnly(...)` on update block any extra fields (e.g., `role`, `isAdmin`, `isVerified`).
4. **Immutable Audit & Identity Fields**: `uid`, `ownerId`, and `createdAt` can never be altered after creation. `lessonAttempts` are append-only immutable records (updates denied).
5. **Temporal Integrity**: `createdAt`, `updatedAt`, and `completedAt` must equal `request.time`.
6. **Bounded Resource Sizes**: Every string, number, and array enforces strict min/max boundaries matching `firebase-blueprint.json` to prevent resource exhaustion.

## 2. The Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unverified Email Create**: User with `email_verified: false` attempts to create `/users/{uid}`.
2. **Cross-User Read (PII/Private Isolation)**: User B attempts `get` on `/users/{userA}` or `list` on `/users/{userA}/savedWords`.
3. **Identity Spoofing on Create**: User A attempts to create `/users/{userA}/savedWords/w1` with `ownerId: "userB"`.
4. **Shadow Field Injection (UserProfile)**: User A creates or updates `/users/{userA}` with extra field `{ "isAdmin": true }`.
5. **Shadow Field Injection (SavedWord)**: User A updates `/users/{userA}/savedWords/w1` adding `{ "verified": true }`.
6. **ID Poisoning**: User A attempts to create `/users/{userA}/savedWords/../../../evil` or a 200-character document ID.
7. **Timestamp Forgery**: User A creates `/users/{userA}` with client-backdated `createdAt: Timestamp(2020-01-01)`.
8. **Immutable Field Tampering**: User A updates `/users/{userA}` modifying `createdAt` or `uid`.
9. **Resource Exhaustion (Oversized String)**: User A creates a `SavedWord` with `meaning` length 500 (> 160 max).
10. **Array Overflow**: User A updates `/users/{userA}` with `completedLessonIds` having 51 items (> 50 max).
11. **Orphaned Subcollection Write**: User A attempts to create `/users/{userA}/savedWords/w1` before `/users/{userA}` exists.
12. **Terminal Attempt Mutation**: User A attempts to `update` an existing `/users/{userA}/lessonAttempts/{attemptId}` to inflate `score` to 100.
