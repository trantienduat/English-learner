# LingoStep Firestore Security Specification

## 1. Data Invariants
1. **Private Member Allowlist Gate**: Only verified admins (`trantienduat98@gmail.com`, `trantienduat98extra@gmail.com`) or verified users whose lowercase email exists in `/allowedMembers/{emailKey}` may read or write any learning, group, or friend collection.
2. **Allowlist Self-Check & Admin-Only Management**: A non-admin verified user may ONLY `get` their own exact `/allowedMembers/{ownEmail}` document to verify eligibility. Listing, reading other emails, creating, updating, or deleting `/allowedMembers` is strictly restricted to verified admins (`isAdmin()`).
3. **Strict Ownership**: Every document in `/users/{userId}`, `/users/{userId}/savedWords/{wordId}`, `/users/{userId}/lessonAttempts/{attemptId}`, and `/users/{userId}/memberships/{groupId}` is private to `userId == request.auth.uid` with `isAllowedMember()`.
4. **Master Gate**: A `savedWords`, `lessonAttempts`, or `memberships` document cannot be created or accessed unless the parent `/users/{userId}` document exists.
5. **No Shadow Fields**: Exact `keys().hasAll(...)` + `keys().hasOnly(...)` on create and action-scoped `affectedKeys().hasOnly(...)` on update block any extra fields (e.g., `role`, `isAdmin`, `isVerified`).
6. **Immutable Audit & Identity Fields**: `uid`, `ownerId`, and `createdAt` can never be altered after creation. `lessonAttempts` and `allowedMembers` are immutable once created (updates denied).
7. **Temporal Integrity**: `createdAt`, `updatedAt`, and `completedAt` must equal `request.time`.
8. **Bounded Resource Sizes**: Every string, number, and array enforces strict min/max boundaries matching `firebase-blueprint.json` to prevent resource exhaustion.

## 2. The Dirty Dozen+ Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unverified Email Create**: User with `email_verified: false` attempts to create `/users/{uid}` or spoof an admin email.
2. **Non-Allowlisted User Access**: Authenticated verified user not in `/allowedMembers` attempts to create `/users/{uid}`, read `/groups/{code}`, or read `/friendCodes/{code}`.
3. **Non-Admin Self-Allowlist Escalation**: Non-admin user attempts to `create` `/allowedMembers/{ownEmail}` to grant themselves access.
4. **Non-Admin Allowlist Scraping (PII Isolation)**: Non-admin user attempts `list` on `/allowedMembers` or `get` on `/allowedMembers/other@example.com`.
5. **Cross-User Read (PII/Private Isolation)**: Allowlisted User B attempts `get` on `/users/{userA}` or `list` on `/users/{userA}/savedWords`.
6. **Identity Spoofing on Create**: User A attempts to create `/users/{userA}/savedWords/w1` with `ownerId: "userB"`.
7. **Shadow Field Injection (UserProfile / AllowedMember)**: User creates `/users/{userA}` with `{ "isAdmin": true }` or admin creates `/allowedMembers/{email}` with extra field `{ "role": "superadmin" }`.
8. **ID Poisoning**: User attempts to create `/users/{userA}/savedWords/../../../evil`, an oversized 200-char ID, or an invalid email key in `/allowedMembers/not-an-email`.
9. **Timestamp Forgery**: User or admin creates a document with client-backdated `createdAt: Timestamp(2020-01-01)`.
10. **Immutable Field Tampering**: User updates `/users/{userA}` modifying `createdAt` or `uid`.
11. **Resource Exhaustion (Oversized String & Array Overflow)**: User creates `SavedWord` with `meaning` length 500 (> 160 max) or updates `completedLessonIds` with 51 items (> 50 max).
12. **Orphaned Subcollection Write & Terminal Mutation**: User writes `/users/{userA}/savedWords/w1` before `/users/{userA}` exists, or updates an existing `/users/{userA}/lessonAttempts/{attemptId}`.
