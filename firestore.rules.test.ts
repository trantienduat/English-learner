/**
 * LingoStep Firestore Security Rules — Dirty Dozen Adversarial Test Specification
 *
 * Documents and verifies all 12 adversarial payloads from security_spec.md
 * against the hardened rules in firestore.rules.
 */

export interface AdversarialCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expectedResult: 'PERMISSION_DENIED';
  enforcedBy: string;
}

export const DIRTY_DOZEN_CASES: AdversarialCase[] = [
  {
    id: 1,
    name: 'Unverified Email Create',
    operation: 'create',
    path: '/users/userA',
    auth: { uid: 'userA', email_verified: false },
    payload: { uid: 'userA', displayName: 'Unverified' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'isVerified() requires request.auth.token.email_verified == true',
  },
  {
    id: 2,
    name: 'Cross-User Read (Private Isolation)',
    operation: 'get',
    path: '/users/userA',
    auth: { uid: 'userB', email_verified: true },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'isOwner(userId) requires request.auth.uid == userId',
  },
  {
    id: 3,
    name: 'Identity Spoofing on SavedWord Create',
    operation: 'create',
    path: '/users/userA/savedWords/word1',
    auth: { uid: 'userA', email_verified: true },
    payload: { ownerId: 'userB', term: 'Hello', meaning: 'Xin chào' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'isValidSavedWord enforces data.ownerId == userId && data.ownerId == request.auth.uid',
  },
  {
    id: 4,
    name: 'Shadow Field Injection on UserProfile',
    operation: 'create',
    path: '/users/userA',
    auth: { uid: 'userA', email_verified: true },
    payload: { uid: 'userA', isAdmin: true },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'isValidUserProfile enforces data.keys().hasOnly([...])',
  },
  {
    id: 5,
    name: 'Shadow Field Injection on SavedWord Update',
    operation: 'update',
    path: '/users/userA/savedWords/word1',
    auth: { uid: 'userA', email_verified: true },
    payload: { masteryLevel: 2, verified: true },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'isValidSavedWord + affectedKeys().hasOnly(...) block undeclared fields',
  },
  {
    id: 6,
    name: 'ID Poisoning (Oversized or Invalid Document ID)',
    operation: 'create',
    path: `/users/userA/savedWords/${'a'.repeat(200)}`,
    auth: { uid: 'userA', email_verified: true },
    payload: { ownerId: 'userA', term: 'Test', meaning: 'Thử' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'isValidId(wordId) enforces size() <= 128 && matches ^[a-zA-Z0-9_\\-]+$',
  },
  {
    id: 7,
    name: 'Timestamp Forgery on Create',
    operation: 'create',
    path: '/users/userA',
    auth: { uid: 'userA', email_verified: true },
    payload: { uid: 'userA', createdAt: '2020-01-01T00:00:00Z' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'incoming().createdAt == request.time && incoming().updatedAt == request.time',
  },
  {
    id: 8,
    name: 'Immutable Field Tampering on UserProfile Update',
    operation: 'update',
    path: '/users/userA',
    auth: { uid: 'userA', email_verified: true },
    payload: { uid: 'userB', createdAt: '2025-01-01T00:00:00Z' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'incoming().uid == existing().uid && incoming().createdAt == existing().createdAt',
  },
  {
    id: 9,
    name: 'Resource Exhaustion (Oversized Meaning String)',
    operation: 'create',
    path: '/users/userA/savedWords/word_big',
    auth: { uid: 'userA', email_verified: true },
    payload: { ownerId: 'userA', term: 'Big', meaning: 'x'.repeat(500) },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'isValidSavedWord enforces data.meaning.size() <= 160',
  },
  {
    id: 10,
    name: 'Array Overflow on completedLessonIds',
    operation: 'update',
    path: '/users/userA',
    auth: { uid: 'userA', email_verified: true },
    payload: {
      completedLessonIds: Array.from({ length: 51 }, (_, i) => `lesson_${i}`),
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'isBoundedStringList(data.completedLessonIds, 50) enforces arr.size() <= 50',
  },
  {
    id: 11,
    name: 'Orphaned Subcollection Write Without Parent User Doc',
    operation: 'create',
    path: '/users/ghostUser/savedWords/word1',
    auth: { uid: 'ghostUser', email_verified: true },
    payload: { ownerId: 'ghostUser', term: 'Hello', meaning: 'Xin chào' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'Master Gate requires exists(/databases/$(database)/documents/users/$(userId))',
  },
  {
    id: 12,
    name: 'Terminal State Mutation on LessonAttempt',
    operation: 'update',
    path: '/users/userA/lessonAttempts/att_1',
    auth: { uid: 'userA', email_verified: true },
    payload: { score: 100 },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'lessonAttempts enforces allow update: if false; allow delete: if false;',
  },
  {
    id: 13,
    name: 'Non-Allowlisted User Attempt to Create Profile',
    operation: 'create',
    path: '/users/outsider1',
    auth: { uid: 'outsider1', email_verified: true },
    payload: { uid: 'outsider1', displayName: 'Outsider' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'isOwner(userId) requires isAllowedMember() (admin or doc in /allowedMembers/{email})',
  },
  {
    id: 14,
    name: 'Non-Admin Self-Allowlist Escalation',
    operation: 'create',
    path: '/allowedMembers/outsider@gmail.com',
    auth: { uid: 'outsider1', email_verified: true },
    payload: {
      email: 'outsider@gmail.com',
      note: 'Self',
      addedBy: 'outsider@gmail.com',
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'allowedMembers create strictly requires isAdmin()',
  },
  {
    id: 15,
    name: 'Non-Admin Allowlist Scraping (List / Cross-Email Get)',
    operation: 'list',
    path: '/allowedMembers',
    auth: { uid: 'member1', email_verified: true },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'allowedMembers list strictly requires isAdmin(); get restricted to own email or isAdmin()',
  },
];
