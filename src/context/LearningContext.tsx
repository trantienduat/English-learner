import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  signInWithGoogle,
  signOutUser,
} from '../lib/firebase';
import type {
  LearningLevel,
  TopicCategory,
  VocabItem,
} from '../data/curriculum';
import { trackTelemetry } from '../lib/telemetry';

export interface LearnerProfile {
  displayName: string;
  xp: number;
  streakDays: number;
  lastStudyDate: string;
  dailyGoalMinutes: number;
  speechRate: number;
  completedLessonIds: string[];
  masteredWordIds: string[];
}

export interface SavedWordEntry {
  id: string;
  term: string;
  ipa: string;
  meaning: string;
  example: string;
  category: TopicCategory;
  masteryLevel: number;
  updatedAtMs: number;
}

export interface LessonAttemptEntry {
  id: string;
  lessonId: string;
  score: number;
  xpEarned: number;
  completedAtMs: number;
}

export interface GroupMembershipEntry {
  groupId: string;
  groupName: string;
  joinedAtMs: number;
}

export interface StudyGroupInfo {
  groupId: string;
  name: string;
  creatorId: string;
  weeklyGoalXp: number;
}

export interface GroupMemberEntry {
  uid: string;
  groupId: string;
  displayName: string;
  xp: number;
  streakDays: number;
  completedLessons: number;
  cheers: number;
}

export interface FriendshipEntry {
  pairId: string;
  users: string[];
  requesterId: string;
  recipientId: string;
  requesterName: string;
  recipientName: string;
  requesterCode: string;
  recipientCode: string;
  status: 'pending' | 'accepted';
  createdAtMs: number;
}

export interface FriendLeaderboardEntry {
  pairId: string;
  uid: string;
  friendCode: string;
  displayName: string;
  level: LearningLevel;
  xp: number;
  streakDays: number;
  completedLessons: number;
}

const VALID_CATEGORIES: ReadonlySet<TopicCategory> = new Set([
  'greetings',
  'numbers',
  'family',
  'food',
  'travel',
  'daily',
  'work',
  'plans',
  'custom',
]);

const VALID_LEVELS: ReadonlySet<LearningLevel> = new Set(['A0', 'A1', 'A2']);

const ID_REGEX = /^[a-zA-Z0-9_-]+$/;
const GROUP_CODE_REGEX = /^[A-Z0-9]{6,12}$/;
const DATE_REGEX = /^(\d{4}-\d{2}-\d{2})?$/;

const LOCAL_STORAGE_KEY = 'lingostep_guest_state_v1';
const LOCAL_LEVEL_KEY = 'lingostep_selected_level_v1';

interface LocalStateSnapshot {
  profile: LearnerProfile;
  savedWords: SavedWordEntry[];
  attempts: LessonAttemptEntry[];
}

const DEFAULT_PROFILE: LearnerProfile = {
  displayName: 'Bạn mới',
  xp: 0,
  streakDays: 0,
  lastStudyDate: '',
  dailyGoalMinutes: 10,
  speechRate: 0.9,
  completedLessonIds: [],
  masteredWordIds: [],
};

function getTodayDateString(): string {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function getYesterdayDateString(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function computeUpdatedStreak(
  currentStreak: number,
  lastDate: string
): { streakDays: number; lastStudyDate: string } {
  const today = getTodayDateString();
  if (lastDate === today) {
    return {
      streakDays: Math.max(1, Math.min(3650, Math.round(currentStreak))),
      lastStudyDate: today,
    };
  }
  const yesterday = getYesterdayDateString();
  if (lastDate === yesterday) {
    return {
      streakDays: Math.min(3650, Math.round(currentStreak) + 1),
      lastStudyDate: today,
    };
  }
  return { streakDays: 1, lastStudyDate: today };
}

function sanitizeId(raw: string, prefix: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  if (cleaned && ID_REGEX.test(cleaned)) return cleaned;
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function generateGroupCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function deriveFriendCode(uid: string, salt = 0): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const input = salt === 0 ? uid : `${uid}#${salt}`;
  let h1 = 2166136261 >>> 0;
  let h2 = 5381 >>> 0;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 16777619) >>> 0;
    h2 = (((h2 << 5) + h2) ^ ch) >>> 0;
  }
  let suffix = '';
  let combined = h1;
  for (let i = 0; i < 3; i++) {
    suffix += alphabet[combined % alphabet.length];
    combined = Math.floor(combined / alphabet.length);
  }
  let combined2 = h2;
  for (let i = 0; i < 3; i++) {
    suffix += alphabet[combined2 % alphabet.length];
    combined2 = Math.floor(combined2 / alphabet.length);
  }
  return `FR${suffix}`;
}

function sanitizeLevel(value: unknown): LearningLevel {
  return typeof value === 'string' && VALID_LEVELS.has(value as LearningLevel)
    ? (value as LearningLevel)
    : 'A0';
}

function loadSavedLevel(): LearningLevel {
  try {
    const raw = window.localStorage.getItem(LOCAL_LEVEL_KEY);
    return sanitizeLevel(raw);
  } catch {
    return 'A0';
  }
}

function sanitizeDisplayName(name: string | null | undefined): string {
  const trimmed = (name || 'Học viên').trim().slice(0, 100);
  return trimmed.length > 0 ? trimmed : 'Học viên';
}

function sanitizeCategory(cat: string): TopicCategory {
  return VALID_CATEGORIES.has(cat as TopicCategory)
    ? (cat as TopicCategory)
    : 'custom';
}

function sanitizeStringList(list: string[], maxItems: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    const trimmed = String(item).trim().slice(0, 64);
    if (trimmed.length >= 1 && !seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
      if (out.length >= maxItems) break;
    }
  }
  return out;
}

function loadGuestState(): LocalStateSnapshot {
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) {
      return { profile: DEFAULT_PROFILE, savedWords: [], attempts: [] };
    }
    const parsed = JSON.parse(raw) as Partial<LocalStateSnapshot>;
    return {
      profile: {
        ...DEFAULT_PROFILE,
        ...(parsed.profile || {}),
        completedLessonIds: sanitizeStringList(
          parsed.profile?.completedLessonIds || [],
          50
        ),
        masteredWordIds: sanitizeStringList(
          parsed.profile?.masteredWordIds || [],
          200
        ),
      },
      savedWords: Array.isArray(parsed.savedWords) ? parsed.savedWords : [],
      attempts: Array.isArray(parsed.attempts) ? parsed.attempts : [],
    };
  } catch {
    return { profile: DEFAULT_PROFILE, savedWords: [], attempts: [] };
  }
}

function saveGuestState(snapshot: LocalStateSnapshot) {
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota errors in guest mode
  }
}

function tsToMs(value: unknown): number {
  if (
    value &&
    typeof value === 'object' &&
    'toMillis' in value &&
    typeof (value as Timestamp).toMillis === 'function'
  ) {
    return (value as Timestamp).toMillis();
  }
  return Date.now();
}

interface LearningContextValue {
  user: User | null;
  authReady: boolean;
  isSyncing: boolean;
  authError: string | null;
  profile: LearnerProfile;
  selectedLevel: LearningLevel;
  setSelectedLevel: (level: LearningLevel) => void;
  savedWords: SavedWordEntry[];
  attempts: LessonAttemptEntry[];
  memberships: GroupMembershipEntry[];
  activeGroupId: string | null;
  setActiveGroupId: (id: string | null) => void;
  activeGroup: StudyGroupInfo | null;
  activeGroupMembers: GroupMemberEntry[];
  myFriendCode: string | null;
  incomingRequests: FriendshipEntry[];
  outgoingRequests: FriendshipEntry[];
  acceptedFriends: FriendLeaderboardEntry[];
  handleGoogleSignIn: () => Promise<void>;
  handleSignOut: () => Promise<void>;
  completeLesson: (
    lessonId: string,
    score: number,
    xpEarned: number
  ) => Promise<void>;
  awardPracticeXp: (xpGain: number, activityKey?: string) => Promise<void>;
  markWordMastered: (wordId: string, awardXp?: boolean) => Promise<void>;
  toggleBookmarkVocab: (vocab: VocabItem) => Promise<boolean>;
  isVocabBookmarked: (termOrId: string) => boolean;
  addCustomWord: (input: {
    term: string;
    ipa: string;
    meaning: string;
    example: string;
    category: TopicCategory;
  }) => Promise<void>;
  updateSavedWord: (
    wordId: string,
    input: {
      term: string;
      ipa: string;
      meaning: string;
      example: string;
      category: TopicCategory;
    }
  ) => Promise<void>;
  cycleWordMastery: (wordId: string, nextLevel: number) => Promise<void>;
  deleteSavedWord: (wordId: string) => Promise<void>;
  setSpeechRate: (rate: number) => void;
  setDailyGoalMinutes: (minutes: number) => Promise<void>;
  createStudyGroup: (
    name: string,
    weeklyGoalXp: number
  ) => Promise<{ ok: boolean; groupId?: string; error?: string }>;
  joinStudyGroup: (
    rawCode: string
  ) => Promise<{ ok: boolean; groupId?: string; error?: string }>;
  leaveStudyGroup: (groupId: string) => Promise<void>;
  cheerGroupMember: (groupId: string, memberUid: string) => Promise<void>;
  sendFriendRequest: (
    rawCode: string
  ) => Promise<{ ok: boolean; message?: string; error?: string }>;
  acceptFriendRequest: (pairId: string) => Promise<void>;
  removeFriendship: (pairId: string) => Promise<void>;
  refreshFriendsStats: () => Promise<void>;
}

const LearningContext = createContext<LearningContextValue | null>(null);

export function LearningProvider({ children }: { children: React.ReactNode }) {
  const initialGuest = useRef<LocalStateSnapshot | null>(null);
  if (!initialGuest.current) {
    initialGuest.current = loadGuestState();
  }

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profileReady, setProfileReady] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [profile, setProfile] = useState<LearnerProfile>(
    initialGuest.current.profile
  );
  const [selectedLevel, setSelectedLevelState] = useState<LearningLevel>(() =>
    loadSavedLevel()
  );
  const [savedWords, setSavedWords] = useState<SavedWordEntry[]>(
    initialGuest.current.savedWords
  );
  const [attempts, setAttempts] = useState<LessonAttemptEntry[]>(
    initialGuest.current.attempts
  );

  // Friend Competition Group states
  const [memberships, setMemberships] = useState<GroupMembershipEntry[]>([]);
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);
  const [activeGroup, setActiveGroup] = useState<StudyGroupInfo | null>(null);
  const [activeGroupMembers, setActiveGroupMembers] = useState<
    GroupMemberEntry[]
  >([]);

  // Add Friend (peer-to-peer) states
  const [myFriendCode, setMyFriendCode] = useState<string | null>(null);
  const [friendships, setFriendships] = useState<FriendshipEntry[]>([]);
  const [acceptedFriends, setAcceptedFriends] = useState<
    FriendLeaderboardEntry[]
  >([]);

  const profileRef = useRef(profile);
  profileRef.current = profile;

  const selectedLevelRef = useRef(selectedLevel);
  selectedLevelRef.current = selectedLevel;

  const membershipsRef = useRef(memberships);
  membershipsRef.current = memberships;

  const myFriendCodeRef = useRef(myFriendCode);
  myFriendCodeRef.current = myFriendCode;

  const friendshipsRef = useRef(friendships);
  friendshipsRef.current = friendships;

  const speechDebounceRef = useRef<number | null>(null);

  // Helper: sync current user's public friend card in /friendCodes/{code}
  const syncMyFriendCodeCard = useCallback(
    async (
      uid: string,
      next: {
        displayName: string;
        level: LearningLevel;
        xp: number;
        streakDays: number;
        completedLessons: number;
      }
    ): Promise<string | null> => {
      const safeName = sanitizeDisplayName(next.displayName);
      const safeLevel = sanitizeLevel(next.level);
      const safeXp = Math.max(0, Math.min(1000000, Math.round(next.xp)));
      const safeStreak = Math.max(0, Math.min(3650, Math.round(next.streakDays)));
      const safeLessons = Math.max(
        0,
        Math.min(500, Math.round(next.completedLessons))
      );

      let targetCode = myFriendCodeRef.current;
      if (!targetCode) {
        for (let salt = 0; salt < 5; salt++) {
          const candidate = deriveFriendCode(uid, salt);
          const candidatePath = `friendCodes/${candidate}`;
          try {
            const snap = await getDoc(doc(db, 'friendCodes', candidate));
            if (!snap.exists()) {
              await setDoc(doc(db, 'friendCodes', candidate), {
                friendCode: candidate,
                uid,
                displayName: safeName,
                level: safeLevel,
                xp: safeXp,
                streakDays: safeStreak,
                completedLessons: safeLessons,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
              myFriendCodeRef.current = candidate;
              setMyFriendCode(candidate);
              return candidate;
            }
            if (snap.data().uid === uid) {
              targetCode = candidate;
              myFriendCodeRef.current = candidate;
              setMyFriendCode(candidate);
              break;
            }
          } catch (err) {
            handleFirestoreError(err, OperationType.WRITE, candidatePath);
            return null;
          }
        }
      }

      if (!targetCode) return null;
      const cardPath = `friendCodes/${targetCode}`;
      try {
        await updateDoc(doc(db, 'friendCodes', targetCode), {
          displayName: safeName,
          level: safeLevel,
          xp: safeXp,
          streakDays: safeStreak,
          completedLessons: safeLessons,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, cardPath);
      }
      return targetCode;
    },
    []
  );

  // Helper: sync current user's XP/streak/lessons into every friend group they belong to
  const syncMyGroupLeaderboardStats = useCallback(
    async (
      uid: string,
      next: {
        displayName: string;
        xp: number;
        streakDays: number;
        completedLessons: number;
      }
    ) => {
      const joined = membershipsRef.current;
      if (!joined.length) return;
      await Promise.all(
        joined.map(async (m) => {
          const memberPath = `groups/${m.groupId}/members/${uid}`;
          try {
            await updateDoc(doc(db, 'groups', m.groupId, 'members', uid), {
              displayName: sanitizeDisplayName(next.displayName),
              xp: Math.max(0, Math.min(1000000, Math.round(next.xp))),
              streakDays: Math.max(
                0,
                Math.min(3650, Math.round(next.streakDays))
              ),
              completedLessons: Math.max(
                0,
                Math.min(500, Math.round(next.completedLessons))
              ),
              updatedAt: serverTimestamp(),
            });
          } catch (err) {
            // If user was removed from group externally, don't crash learning flow
            console.warn('Could not sync group stats for', memberPath, err);
          }
        })
      );
    },
    []
  );

  // Persist guest mode changes cleanly
  useEffect(() => {
    if (authReady && !user) {
      saveGuestState({ profile, savedWords, attempts });
    }
  }, [authReady, user, profile, savedWords, attempts]);

  // Listen to Firebase Auth
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (!firebaseUser) {
        setProfileReady(false);
        setMemberships([]);
        setActiveGroupId(null);
        setActiveGroup(null);
        setActiveGroupMembers([]);
        setMyFriendCode(null);
        myFriendCodeRef.current = null;
        setFriendships([]);
        setAcceptedFriends([]);
        const guest = loadGuestState();
        setProfile(guest.profile);
        setSavedWords(guest.savedWords);
        setAttempts(guest.attempts);
      }
    });
    return unsubscribe;
  }, []);

  // Ensure Firestore profile exists on verified sign-in and load attempts
  useEffect(() => {
    const uid = user?.uid;
    if (!authReady || !uid || !user.emailVerified) {
      return;
    }

    let cancelled = false;

    async function initUserData() {
      setIsSyncing(true);
      const userPath = `users/${uid}`;
      try {
        const userDocRef = doc(db, 'users', uid!);
        const snap = await getDoc(userDocRef);

        if (!snap.exists()) {
          const guest = loadGuestState();
          const safeLastDate = DATE_REGEX.test(guest.profile.lastStudyDate)
            ? guest.profile.lastStudyDate
            : '';
          const newProfileDoc = {
            uid: uid!,
            displayName: sanitizeDisplayName(user?.displayName),
            xp: Math.max(0, Math.min(1000000, Math.round(guest.profile.xp))),
            streakDays: Math.max(
              0,
              Math.min(3650, Math.round(guest.profile.streakDays))
            ),
            lastStudyDate: safeLastDate,
            dailyGoalMinutes: Math.max(
              5,
              Math.min(120, Math.round(guest.profile.dailyGoalMinutes))
            ),
            speechRate: Math.max(
              0.5,
              Math.min(1.5, Number(guest.profile.speechRate.toFixed(2)))
            ),
            completedLessonIds: sanitizeStringList(
              guest.profile.completedLessonIds,
              50
            ),
            masteredWordIds: sanitizeStringList(
              guest.profile.masteredWordIds,
              200
            ),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          await setDoc(userDocRef, newProfileDoc);
          if (!cancelled) {
            setProfile({
              displayName: newProfileDoc.displayName,
              xp: newProfileDoc.xp,
              streakDays: newProfileDoc.streakDays,
              lastStudyDate: newProfileDoc.lastStudyDate,
              dailyGoalMinutes: newProfileDoc.dailyGoalMinutes,
              speechRate: newProfileDoc.speechRate,
              completedLessonIds: newProfileDoc.completedLessonIds,
              masteredWordIds: newProfileDoc.masteredWordIds,
            });
          }
        } else if (!cancelled) {
          const data = snap.data();
          setProfile({
            displayName: sanitizeDisplayName(
              typeof data.displayName === 'string'
                ? data.displayName
                : user?.displayName
            ),
            xp: typeof data.xp === 'number' ? data.xp : 0,
            streakDays:
              typeof data.streakDays === 'number' ? data.streakDays : 0,
            lastStudyDate:
              typeof data.lastStudyDate === 'string' ? data.lastStudyDate : '',
            dailyGoalMinutes:
              typeof data.dailyGoalMinutes === 'number'
                ? data.dailyGoalMinutes
                : 10,
            speechRate:
              typeof data.speechRate === 'number' ? data.speechRate : 0.9,
            completedLessonIds: Array.isArray(data.completedLessonIds)
              ? sanitizeStringList(data.completedLessonIds, 50)
              : [],
            masteredWordIds: Array.isArray(data.masteredWordIds)
              ? sanitizeStringList(data.masteredWordIds, 200)
              : [],
          });
        }

        // Load recent lesson attempts (one-time bounded read)
        const attemptsPath = `users/${uid}/lessonAttempts`;
        try {
          const qAttempts = query(
            collection(db, 'users', uid!, 'lessonAttempts'),
            where('ownerId', '==', uid!),
            limit(30)
          );
          const attemptSnaps = await getDocs(qAttempts);
          if (!cancelled) {
            const loadedAttempts: LessonAttemptEntry[] = attemptSnaps.docs
              .map((d) => {
                const data = d.data();
                return {
                  id: d.id,
                  lessonId: String(data.lessonId || ''),
                  score: Number(data.score || 0),
                  xpEarned: Number(data.xpEarned || 0),
                  completedAtMs: tsToMs(data.completedAt),
                };
              })
              .sort((a, b) => b.completedAtMs - a.completedAtMs);
            setAttempts(loadedAttempts);
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.LIST, attemptsPath);
        }

        if (!cancelled) {
          setProfileReady(true);
        }
      } catch (err) {
        if (!cancelled) {
          setIsSyncing(false);
        }
        handleFirestoreError(err, OperationType.GET, userPath);
      } finally {
        if (!cancelled) {
          setIsSyncing(false);
        }
      }
    }

    initUserData().catch((err) => {
      console.error('Failed to initialize learner profile:', err);
    });

    return () => {
      cancelled = true;
    };
  }, [authReady, user?.uid, user?.emailVerified, user?.displayName]);

  // Live sync saved vocabulary notebook once profile is ready
  useEffect(() => {
    const uid = user?.uid;
    if (!authReady || !profileReady || !uid || !user.emailVerified) return;

    const wordsPath = `users/${uid}/savedWords`;
    const liveQuery = query(
      collection(db, 'users', uid, 'savedWords'),
      where('ownerId', '==', uid),
      limit(100)
    );

    const unsubscribe = onSnapshot(
      liveQuery,
      (snapshot) => {
        const list: SavedWordEntry[] = snapshot.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              term: String(data.term || ''),
              ipa: String(data.ipa || ''),
              meaning: String(data.meaning || ''),
              example: String(data.example || ''),
              category: sanitizeCategory(String(data.category || 'custom')),
              masteryLevel: Math.max(
                0,
                Math.min(3, Math.round(Number(data.masteryLevel || 0)))
              ),
              updatedAtMs: tsToMs(data.updatedAt),
            };
          })
          .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
        setSavedWords(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, wordsPath);
      }
    );

    return unsubscribe;
  }, [authReady, profileReady, user?.uid, user?.emailVerified]);

  // Live sync user's joined friend groups list
  useEffect(() => {
    const uid = user?.uid;
    if (!authReady || !profileReady || !uid || !user.emailVerified) return;

    const path = `users/${uid}/memberships`;
    const q = query(
      collection(db, 'users', uid, 'memberships'),
      where('ownerId', '==', uid),
      limit(20)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list: GroupMembershipEntry[] = snapshot.docs
          .map((d) => {
            const data = d.data();
            return {
              groupId: String(data.groupId || d.id),
              groupName: String(data.groupName || 'Nhóm học'),
              joinedAtMs: tsToMs(data.joinedAt),
            };
          })
          .sort((a, b) => b.joinedAtMs - a.joinedAtMs);

        setMemberships(list);
        setActiveGroupId((prev) => {
          if (prev && list.some((m) => m.groupId === prev)) return prev;
          return list[0]?.groupId ?? null;
        });
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );

    return unsubscribe;
  }, [authReady, profileReady, user?.uid, user?.emailVerified]);

  // Live sync active friend group metadata & leaderboard members
  useEffect(() => {
    const uid = user?.uid;
    if (
      !authReady ||
      !profileReady ||
      !uid ||
      !user.emailVerified ||
      !activeGroupId
    ) {
      setActiveGroup(null);
      setActiveGroupMembers([]);
      return;
    }

    let cancelled = false;
    const groupPath = `groups/${activeGroupId}`;

    getDoc(doc(db, 'groups', activeGroupId))
      .then((snap) => {
        if (cancelled) return;
        if (snap.exists()) {
          const data = snap.data();
          setActiveGroup({
            groupId: String(data.groupId || activeGroupId),
            name: String(data.name || 'Nhóm học tiếng Anh'),
            creatorId: String(data.creatorId || ''),
            weeklyGoalXp: Number(data.weeklyGoalXp || 200),
          });
        } else {
          setActiveGroup(null);
        }
      })
      .catch((err) => {
        handleFirestoreError(err, OperationType.GET, groupPath);
      });

    const membersPath = `groups/${activeGroupId}/members`;
    const membersQuery = query(
      collection(db, 'groups', activeGroupId, 'members'),
      where('groupId', '==', activeGroupId),
      limit(30)
    );

    const unsubscribe = onSnapshot(
      membersQuery,
      (snapshot) => {
        const list: GroupMemberEntry[] = snapshot.docs
          .map((d) => {
            const data = d.data();
            return {
              uid: String(data.uid || d.id),
              groupId: String(data.groupId || activeGroupId),
              displayName: String(data.displayName || 'Học viên'),
              xp: Number(data.xp || 0),
              streakDays: Number(data.streakDays || 0),
              completedLessons: Number(data.completedLessons || 0),
              cheers: Number(data.cheers || 0),
            };
          })
          .sort((a, b) => b.xp - a.xp || b.streakDays - a.streakDays);

        setActiveGroupMembers(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, membersPath);
      }
    );

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [authReady, profileReady, user?.uid, user?.emailVerified, activeGroupId]);

  // Ensure user's personal /friendCodes/{code} card exists once profile is ready
  useEffect(() => {
    const uid = user?.uid;
    if (!authReady || !profileReady || !uid || !user.emailVerified) return;

    const cur = profileRef.current;
    syncMyFriendCodeCard(uid, {
      displayName: cur.displayName,
      level: selectedLevelRef.current,
      xp: cur.xp,
      streakDays: cur.streakDays,
      completedLessons: cur.completedLessonIds.length,
    }).catch((err) => {
      console.error('Failed to sync friend code card:', err);
    });
  }, [
    authReady,
    profileReady,
    user?.uid,
    user?.emailVerified,
    syncMyFriendCodeCard,
  ]);

  // Live sync peer-to-peer friendships (pending + accepted)
  useEffect(() => {
    const uid = user?.uid;
    if (!authReady || !profileReady || !uid || !user.emailVerified) return;

    const path = 'friendships';
    const q = query(
      collection(db, 'friendships'),
      where('users', 'array-contains', uid),
      limit(50)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list: FriendshipEntry[] = snapshot.docs
          .map((d) => {
            const data = d.data();
            return {
              pairId: String(data.pairId || d.id),
              users: Array.isArray(data.users)
                ? data.users.map((u) => String(u))
                : [],
              requesterId: String(data.requesterId || ''),
              recipientId: String(data.recipientId || ''),
              requesterName: String(data.requesterName || 'Học viên'),
              recipientName: String(data.recipientName || 'Học viên'),
              requesterCode: String(data.requesterCode || ''),
              recipientCode: String(data.recipientCode || ''),
              status:
                data.status === 'accepted'
                  ? ('accepted' as const)
                  : ('pending' as const),
              createdAtMs: tsToMs(data.createdAt),
            };
          })
          .sort((a, b) => b.createdAtMs - a.createdAtMs);

        setFriendships(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );

    return unsubscribe;
  }, [authReady, profileReady, user?.uid, user?.emailVerified]);

  // Load live friend cards for accepted friends
  const loadAcceptedFriendCards = useCallback(
    async (uid: string, list: FriendshipEntry[]) => {
      const accepted = list.filter((f) => f.status === 'accepted');
      if (accepted.length === 0) {
        setAcceptedFriends([]);
        return;
      }

      const entries = await Promise.all(
        accepted.map(async (f): Promise<FriendLeaderboardEntry> => {
          const isRequester = f.requesterId === uid;
          const friendUid = isRequester ? f.recipientId : f.requesterId;
          const friendCode = isRequester ? f.recipientCode : f.requesterCode;
          const fallbackName = isRequester ? f.recipientName : f.requesterName;

          if (!GROUP_CODE_REGEX.test(friendCode)) {
            return {
              pairId: f.pairId,
              uid: friendUid,
              friendCode,
              displayName: fallbackName,
              level: 'A0',
              xp: 0,
              streakDays: 0,
              completedLessons: 0,
            };
          }

          const cardPath = `friendCodes/${friendCode}`;
          try {
            const snap = await getDoc(doc(db, 'friendCodes', friendCode));
            if (snap.exists()) {
              const data = snap.data();
              return {
                pairId: f.pairId,
                uid: String(data.uid || friendUid),
                friendCode,
                displayName: sanitizeDisplayName(
                  typeof data.displayName === 'string'
                    ? data.displayName
                    : fallbackName
                ),
                level: sanitizeLevel(data.level),
                xp: Number(data.xp || 0),
                streakDays: Number(data.streakDays || 0),
                completedLessons: Number(data.completedLessons || 0),
              };
            }
          } catch (err) {
            handleFirestoreError(err, OperationType.GET, cardPath);
          }

          return {
            pairId: f.pairId,
            uid: friendUid,
            friendCode,
            displayName: fallbackName,
            level: 'A0',
            xp: 0,
            streakDays: 0,
            completedLessons: 0,
          };
        })
      );

      setAcceptedFriends(
        entries.sort((a, b) => b.xp - a.xp || b.streakDays - a.streakDays)
      );
    },
    []
  );

  useEffect(() => {
    const uid = user?.uid;
    if (!authReady || !profileReady || !uid || !user.emailVerified) return;
    loadAcceptedFriendCards(uid, friendships).catch((err) => {
      console.error('Failed to load accepted friend cards:', err);
    });
  }, [
    authReady,
    profileReady,
    user?.uid,
    user?.emailVerified,
    friendships,
    loadAcceptedFriendCards,
  ]);

  const handleGoogleSignIn = useCallback(async () => {
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (error) {
      const msg =
        error instanceof Error && error.message.includes('popup-closed')
          ? 'Bạn đã đóng cửa sổ đăng nhập.'
          : 'Không thể đăng nhập bằng Google lúc này. Vui lòng thử lại.';
      setAuthError(msg);
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    setAuthError(null);
    try {
      await signOutUser();
    } catch {
      setAuthError('Không thể đăng xuất lúc này.');
    }
  }, []);

  const completeLesson = useCallback(
    async (lessonId: string, score: number, xpEarned: number) => {
      const safeLessonId = sanitizeId(lessonId, 'lesson');
      const safeScore = Math.max(0, Math.min(100, Math.round(score)));
      const safeXpEarned = Math.max(0, Math.min(500, Math.round(xpEarned)));

      const current = profileRef.current;
      const nextCompleted = sanitizeStringList(
        [...current.completedLessonIds, safeLessonId],
        50
      );
      const streakUpdate = computeUpdatedStreak(
        current.streakDays,
        current.lastStudyDate
      );
      const nextXp = Math.min(1000000, current.xp + safeXpEarned);

      const updatedProfile: LearnerProfile = {
        ...current,
        xp: nextXp,
        streakDays: streakUpdate.streakDays,
        lastStudyDate: streakUpdate.lastStudyDate,
        completedLessonIds: nextCompleted,
      };
      setProfile(updatedProfile);

      const attemptId = sanitizeId(
        `att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        'att'
      );
      const newAttempt: LessonAttemptEntry = {
        id: attemptId,
        lessonId: safeLessonId,
        score: safeScore,
        xpEarned: safeXpEarned,
        completedAtMs: Date.now(),
      };
      setAttempts((prev) => [newAttempt, ...prev].slice(0, 30));
      trackTelemetry('lesson_complete', { level: selectedLevelRef.current });

      const uid = user?.uid;
      if (!uid || !user.emailVerified || !profileReady) return;

      const userPath = `users/${uid}`;
      try {
        await updateDoc(doc(db, 'users', uid), {
          xp: nextXp,
          streakDays: streakUpdate.streakDays,
          lastStudyDate: streakUpdate.lastStudyDate,
          completedLessonIds: nextCompleted,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, userPath);
      }

      const attemptPath = `users/${uid}/lessonAttempts/${attemptId}`;
      try {
        await setDoc(doc(db, 'users', uid, 'lessonAttempts', attemptId), {
          ownerId: uid,
          lessonId: safeLessonId,
          score: safeScore,
          xpEarned: safeXpEarned,
          completedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, attemptPath);
      }

      await Promise.all([
        syncMyGroupLeaderboardStats(uid, {
          displayName: updatedProfile.displayName,
          xp: nextXp,
          streakDays: streakUpdate.streakDays,
          completedLessons: nextCompleted.length,
        }),
        syncMyFriendCodeCard(uid, {
          displayName: updatedProfile.displayName,
          level: selectedLevelRef.current,
          xp: nextXp,
          streakDays: streakUpdate.streakDays,
          completedLessons: nextCompleted.length,
        }),
      ]);
    },
    [
      user?.uid,
      user?.emailVerified,
      profileReady,
      syncMyGroupLeaderboardStats,
      syncMyFriendCodeCard,
    ]
  );

  const awardPracticeXp = useCallback(
    async (xpGain: number, activityKey?: string) => {
      const safeGain = Math.max(0, Math.min(200, Math.round(xpGain)));
      const current = profileRef.current;
      const nextMastered = activityKey
        ? sanitizeStringList(
            [...current.masteredWordIds, sanitizeId(activityKey, 'act')],
            200
          )
        : current.masteredWordIds;
      const nextXp = Math.min(1000000, current.xp + safeGain);
      const streakUpdate = computeUpdatedStreak(
        current.streakDays,
        current.lastStudyDate
      );

      setProfile({
        ...current,
        xp: nextXp,
        streakDays: streakUpdate.streakDays,
        lastStudyDate: streakUpdate.lastStudyDate,
        masteredWordIds: nextMastered,
      });
      trackTelemetry('practice_xp', { level: selectedLevelRef.current });

      const uid = user?.uid;
      if (!uid || !user.emailVerified || !profileReady) return;

      const userPath = `users/${uid}`;
      try {
        await updateDoc(doc(db, 'users', uid), {
          xp: nextXp,
          streakDays: streakUpdate.streakDays,
          lastStudyDate: streakUpdate.lastStudyDate,
          masteredWordIds: nextMastered,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, userPath);
      }

      await Promise.all([
        syncMyGroupLeaderboardStats(uid, {
          displayName: current.displayName,
          xp: nextXp,
          streakDays: streakUpdate.streakDays,
          completedLessons: current.completedLessonIds.length,
        }),
        syncMyFriendCodeCard(uid, {
          displayName: current.displayName,
          level: selectedLevelRef.current,
          xp: nextXp,
          streakDays: streakUpdate.streakDays,
          completedLessons: current.completedLessonIds.length,
        }),
      ]);
    },
    [
      user?.uid,
      user?.emailVerified,
      profileReady,
      syncMyGroupLeaderboardStats,
      syncMyFriendCodeCard,
    ]
  );

  const markWordMastered = useCallback(
    async (wordId: string, awardXp = true) => {
      const safeWordId = sanitizeId(wordId, 'w');
      const current = profileRef.current;
      const alreadyMastered = current.masteredWordIds.includes(safeWordId);
      const nextMastered = sanitizeStringList(
        [...current.masteredWordIds, safeWordId],
        200
      );
      const xpGain = awardXp && !alreadyMastered ? 5 : 0;
      const nextXp = Math.min(1000000, current.xp + xpGain);
      const streakUpdate = computeUpdatedStreak(
        current.streakDays,
        current.lastStudyDate
      );

      if (
        alreadyMastered &&
        current.lastStudyDate === streakUpdate.lastStudyDate
      ) {
        return;
      }

      setProfile({
        ...current,
        xp: nextXp,
        streakDays: streakUpdate.streakDays,
        lastStudyDate: streakUpdate.lastStudyDate,
        masteredWordIds: nextMastered,
      });

      const uid = user?.uid;
      if (!uid || !user.emailVerified || !profileReady) return;

      const userPath = `users/${uid}`;
      try {
        await updateDoc(doc(db, 'users', uid), {
          xp: nextXp,
          streakDays: streakUpdate.streakDays,
          lastStudyDate: streakUpdate.lastStudyDate,
          masteredWordIds: nextMastered,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, userPath);
      }

      if (xpGain > 0) {
        await Promise.all([
          syncMyGroupLeaderboardStats(uid, {
            displayName: current.displayName,
            xp: nextXp,
            streakDays: streakUpdate.streakDays,
            completedLessons: current.completedLessonIds.length,
          }),
          syncMyFriendCodeCard(uid, {
            displayName: current.displayName,
            level: selectedLevelRef.current,
            xp: nextXp,
            streakDays: streakUpdate.streakDays,
            completedLessons: current.completedLessonIds.length,
          }),
        ]);
      }
    },
    [
      user?.uid,
      user?.emailVerified,
      profileReady,
      syncMyGroupLeaderboardStats,
      syncMyFriendCodeCard,
    ]
  );

  const isVocabBookmarked = useCallback(
    (termOrId: string) => {
      const lower = termOrId.trim().toLowerCase();
      return savedWords.some(
        (w) => w.id === termOrId || w.term.trim().toLowerCase() === lower
      );
    },
    [savedWords]
  );

  const toggleBookmarkVocab = useCallback(
    async (vocab: VocabItem): Promise<boolean> => {
      const existingWord = savedWords.find(
        (w) =>
          w.id === vocab.id ||
          w.term.trim().toLowerCase() === vocab.term.trim().toLowerCase()
      );
      const uid = user?.uid;

      if (existingWord) {
        setSavedWords((prev) => prev.filter((w) => w.id !== existingWord.id));
        if (uid && user.emailVerified && profileReady) {
          const path = `users/${uid}/savedWords/${existingWord.id}`;
          try {
            await deleteDoc(doc(db, 'users', uid, 'savedWords', existingWord.id));
          } catch (error) {
            handleFirestoreError(error, OperationType.DELETE, path);
          }
        }
        return false;
      }

      const wordId = sanitizeId(vocab.id, 'word');
      const entry: SavedWordEntry = {
        id: wordId,
        term: vocab.term.trim().slice(0, 80),
        ipa: vocab.ipa.trim().slice(0, 80),
        meaning: vocab.meaning.trim().slice(0, 160),
        example: vocab.example.trim().slice(0, 240),
        category: sanitizeCategory(vocab.category),
        masteryLevel: 1,
        updatedAtMs: Date.now(),
      };
      setSavedWords((prev) => [entry, ...prev]);

      if (uid && user.emailVerified && profileReady) {
        const path = `users/${uid}/savedWords/${wordId}`;
        try {
          await setDoc(doc(db, 'users', uid, 'savedWords', wordId), {
            ownerId: uid,
            term: entry.term,
            ipa: entry.ipa,
            meaning: entry.meaning,
            example: entry.example,
            category: entry.category,
            masteryLevel: entry.masteryLevel,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.CREATE, path);
        }
      }
      return true;
    },
    [savedWords, user?.uid, user?.emailVerified, profileReady]
  );

  const addCustomWord = useCallback(
    async (input: {
      term: string;
      ipa: string;
      meaning: string;
      example: string;
      category: TopicCategory;
    }) => {
      const term = input.term.trim().slice(0, 80);
      const meaning = input.meaning.trim().slice(0, 160);
      if (!term || !meaning) return;

      const ipa = input.ipa.trim().slice(0, 80);
      const example = input.example.trim().slice(0, 240);
      const category = sanitizeCategory(input.category);
      const wordId = sanitizeId(
        `custom_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        'custom'
      );

      const newEntry: SavedWordEntry = {
        id: wordId,
        term,
        ipa,
        meaning,
        example,
        category,
        masteryLevel: 0,
        updatedAtMs: Date.now(),
      };

      const uid = user?.uid;
      if (!uid || !user.emailVerified || !profileReady) {
        setSavedWords((prev) => [newEntry, ...prev]);
        return;
      }

      const path = `users/${uid}/savedWords/${wordId}`;
      try {
        await setDoc(doc(db, 'users', uid, 'savedWords', wordId), {
          ownerId: uid,
          term,
          ipa,
          meaning,
          example,
          category,
          masteryLevel: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, path);
      }
    },
    [user?.uid, user?.emailVerified, profileReady]
  );

  const updateSavedWord = useCallback(
    async (
      wordId: string,
      input: {
        term: string;
        ipa: string;
        meaning: string;
        example: string;
        category: TopicCategory;
      }
    ) => {
      const term = input.term.trim().slice(0, 80);
      const meaning = input.meaning.trim().slice(0, 160);
      if (!term || !meaning) return;

      const ipa = input.ipa.trim().slice(0, 80);
      const example = input.example.trim().slice(0, 240);
      const category = sanitizeCategory(input.category);

      setSavedWords((prev) =>
        prev.map((w) =>
          w.id === wordId
            ? { ...w, term, ipa, meaning, example, category, updatedAtMs: Date.now() }
            : w
        )
      );

      const uid = user?.uid;
      if (!uid || !user.emailVerified || !profileReady) return;

      const path = `users/${uid}/savedWords/${wordId}`;
      try {
        await updateDoc(doc(db, 'users', uid, 'savedWords', wordId), {
          term,
          ipa,
          meaning,
          example,
          category,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [user?.uid, user?.emailVerified, profileReady]
  );

  const cycleWordMastery = useCallback(
    async (wordId: string, nextLevel: number) => {
      const safeLevel = Math.max(0, Math.min(3, Math.round(nextLevel)));
      setSavedWords((prev) =>
        prev.map((w) =>
          w.id === wordId
            ? { ...w, masteryLevel: safeLevel, updatedAtMs: Date.now() }
            : w
        )
      );

      const uid = user?.uid;
      if (!uid || !user.emailVerified || !profileReady) return;

      const path = `users/${uid}/savedWords/${wordId}`;
      try {
        await updateDoc(doc(db, 'users', uid, 'savedWords', wordId), {
          masteryLevel: safeLevel,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [user?.uid, user?.emailVerified, profileReady]
  );

  const deleteSavedWord = useCallback(
    async (wordId: string) => {
      setSavedWords((prev) => prev.filter((w) => w.id !== wordId));

      const uid = user?.uid;
      if (!uid || !user.emailVerified || !profileReady) return;

      const path = `users/${uid}/savedWords/${wordId}`;
      try {
        await deleteDoc(doc(db, 'users', uid, 'savedWords', wordId));
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, path);
      }
    },
    [user?.uid, user?.emailVerified, profileReady]
  );

  const setSpeechRate = useCallback(
    (rate: number) => {
      const clamped = Math.max(0.5, Math.min(1.5, Number(rate.toFixed(2))));
      setProfile((prev) => ({ ...prev, speechRate: clamped }));

      const uid = user?.uid;
      if (!uid || !user.emailVerified || !profileReady) return;

      if (speechDebounceRef.current) {
        window.clearTimeout(speechDebounceRef.current);
      }
      speechDebounceRef.current = window.setTimeout(async () => {
        const path = `users/${uid}`;
        try {
          await updateDoc(doc(db, 'users', uid), {
            speechRate: clamped,
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, path);
        }
      }, 1200);
    },
    [user?.uid, user?.emailVerified, profileReady]
  );

  const setDailyGoalMinutes = useCallback(
    async (minutes: number) => {
      const clamped = Math.max(5, Math.min(120, Math.round(minutes)));
      if (profileRef.current.dailyGoalMinutes === clamped) return;

      setProfile((prev) => ({ ...prev, dailyGoalMinutes: clamped }));

      const uid = user?.uid;
      if (!uid || !user.emailVerified || !profileReady) return;

      const path = `users/${uid}`;
      try {
        await updateDoc(doc(db, 'users', uid), {
          dailyGoalMinutes: clamped,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [user?.uid, user?.emailVerified, profileReady]
  );

  // Friend Group Competition actions
  const createStudyGroup = useCallback(
    async (
      rawName: string,
      weeklyGoalXp: number
    ): Promise<{ ok: boolean; groupId?: string; error?: string }> => {
      const uid = user?.uid;
      if (!uid || !user.emailVerified || !profileReady) {
        return {
          ok: false,
          error: 'Vui lòng đăng nhập Google để tạo nhóm thi đua.',
        };
      }
      const name = rawName.trim().slice(0, 60);
      if (name.length < 2) {
        return { ok: false, error: 'Tên nhóm cần ít nhất 2 ký tự.' };
      }
      const goal = Math.max(50, Math.min(5000, Math.round(weeklyGoalXp)));
      const code = generateGroupCode();

      const groupPath = `groups/${code}`;
      try {
        await setDoc(doc(db, 'groups', code), {
          groupId: code,
          name,
          creatorId: uid,
          weeklyGoalXp: goal,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, groupPath);
      }

      const cur = profileRef.current;
      const memberPath = `groups/${code}/members/${uid}`;
      try {
        await setDoc(doc(db, 'groups', code, 'members', uid), {
          uid,
          groupId: code,
          displayName: sanitizeDisplayName(cur.displayName),
          xp: Math.max(0, Math.min(1000000, Math.round(cur.xp))),
          streakDays: Math.max(0, Math.min(3650, Math.round(cur.streakDays))),
          completedLessons: Math.max(
            0,
            Math.min(500, cur.completedLessonIds.length)
          ),
          cheers: 0,
          joinedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, memberPath);
      }

      const membershipPath = `users/${uid}/memberships/${code}`;
      try {
        await setDoc(doc(db, 'users', uid, 'memberships', code), {
          ownerId: uid,
          groupId: code,
          groupName: name,
          joinedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, membershipPath);
      }

      setActiveGroupId(code);
      trackTelemetry('friend_action');
      return { ok: true, groupId: code };
    },
    [user?.uid, user?.emailVerified, profileReady]
  );

  const joinStudyGroup = useCallback(
    async (
      rawCode: string
    ): Promise<{ ok: boolean; groupId?: string; error?: string }> => {
      const uid = user?.uid;
      if (!uid || !user.emailVerified || !profileReady) {
        return {
          ok: false,
          error: 'Vui lòng đăng nhập Google để tham gia nhóm.',
        };
      }
      const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (!GROUP_CODE_REGEX.test(code)) {
        return {
          ok: false,
          error: 'Mã nhóm không hợp lệ (gồm 6 ký tự chữ và số).',
        };
      }

      const groupPath = `groups/${code}`;
      let groupName = 'Nhóm học tiếng Anh';
      try {
        const snap = await getDoc(doc(db, 'groups', code));
        if (!snap.exists()) {
          return {
            ok: false,
            error: `Không tìm thấy nhóm có mã "${code}". Kiểm tra lại mã mời từ bạn bè nhé.`,
          };
        }
        groupName = String(snap.data().name || groupName).slice(0, 60);
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, groupPath);
      }

      const cur = profileRef.current;
      const memberPath = `groups/${code}/members/${uid}`;
      try {
        const existingMemberSnap = await getDoc(
          doc(db, 'groups', code, 'members', uid)
        );
        if (!existingMemberSnap.exists()) {
          await setDoc(doc(db, 'groups', code, 'members', uid), {
            uid,
            groupId: code,
            displayName: sanitizeDisplayName(cur.displayName),
            xp: Math.max(0, Math.min(1000000, Math.round(cur.xp))),
            streakDays: Math.max(0, Math.min(3650, Math.round(cur.streakDays))),
            completedLessons: Math.max(
              0,
              Math.min(500, cur.completedLessonIds.length)
            ),
            cheers: 0,
            joinedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, memberPath);
      }

      const membershipPath = `users/${uid}/memberships/${code}`;
      try {
        const existingMem = await getDoc(
          doc(db, 'users', uid, 'memberships', code)
        );
        if (!existingMem.exists()) {
          await setDoc(doc(db, 'users', uid, 'memberships', code), {
            ownerId: uid,
            groupId: code,
            groupName,
            joinedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, membershipPath);
      }

      setActiveGroupId(code);
      trackTelemetry('friend_action');
      return { ok: true, groupId: code };
    },
    [user?.uid, user?.emailVerified, profileReady]
  );

  const leaveStudyGroup = useCallback(
    async (groupId: string) => {
      const uid = user?.uid;
      if (!uid || !user.emailVerified || !profileReady) return;

      const memberPath = `groups/${groupId}/members/${uid}`;
      try {
        await deleteDoc(doc(db, 'groups', groupId, 'members', uid));
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, memberPath);
      }

      const membershipPath = `users/${uid}/memberships/${groupId}`;
      try {
        await deleteDoc(doc(db, 'users', uid, 'memberships', groupId));
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, membershipPath);
      }
    },
    [user?.uid, user?.emailVerified, profileReady]
  );

  const cheerGroupMember = useCallback(
    async (groupId: string, memberUid: string) => {
      const uid = user?.uid;
      if (!uid || !user.emailVerified || !profileReady || uid === memberUid) {
        return;
      }

      const memberPath = `groups/${groupId}/members/${memberUid}`;
      try {
        await updateDoc(doc(db, 'groups', groupId, 'members', memberUid), {
          cheers: increment(1),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, memberPath);
      }
    },
    [user?.uid, user?.emailVerified, profileReady]
  );

  const setSelectedLevel = useCallback(
    (level: LearningLevel) => {
      const safe = sanitizeLevel(level);
      setSelectedLevelState(safe);
      selectedLevelRef.current = safe;
      try {
        window.localStorage.setItem(LOCAL_LEVEL_KEY, safe);
      } catch {
        // Ignore storage errors
      }
      const uid = user?.uid;
      if (uid && user.emailVerified && profileReady) {
        const cur = profileRef.current;
        syncMyFriendCodeCard(uid, {
          displayName: cur.displayName,
          level: safe,
          xp: cur.xp,
          streakDays: cur.streakDays,
          completedLessons: cur.completedLessonIds.length,
        }).catch(() => {
          // Handled inside syncMyFriendCodeCard
        });
      }
    },
    [user?.uid, user?.emailVerified, profileReady, syncMyFriendCodeCard]
  );

  // Add Friend (peer-to-peer) actions
  const acceptFriendRequest = useCallback(
    async (pairId: string) => {
      const uid = user?.uid;
      if (!uid || !user.emailVerified || !profileReady) return;
      const path = `friendships/${pairId}`;
      try {
        await updateDoc(doc(db, 'friendships', pairId), {
          status: 'accepted',
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [user?.uid, user?.emailVerified, profileReady]
  );

  const removeFriendship = useCallback(
    async (pairId: string) => {
      const uid = user?.uid;
      if (!uid || !user.emailVerified || !profileReady) return;
      const path = `friendships/${pairId}`;
      try {
        await deleteDoc(doc(db, 'friendships', pairId));
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, path);
      }
    },
    [user?.uid, user?.emailVerified, profileReady]
  );

  const sendFriendRequest = useCallback(
    async (
      rawCode: string
    ): Promise<{ ok: boolean; message?: string; error?: string }> => {
      const uid = user?.uid;
      if (!uid || !user.emailVerified || !profileReady) {
        return {
          ok: false,
          error: 'Vui lòng đăng nhập bằng Google để kết bạn.',
        };
      }

      const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (!GROUP_CODE_REGEX.test(code)) {
        return {
          ok: false,
          error: 'Mã kết bạn không hợp lệ (gồm 6–12 ký tự chữ và số, VD: FRXXXXXX).',
        };
      }

      const cur = profileRef.current;
      const ensuredMyCode =
        myFriendCodeRef.current ||
        (await syncMyFriendCodeCard(uid, {
          displayName: cur.displayName,
          level: selectedLevelRef.current,
          xp: cur.xp,
          streakDays: cur.streakDays,
          completedLessons: cur.completedLessonIds.length,
        }));

      if (!ensuredMyCode) {
        return {
          ok: false,
          error: 'Đang khởi tạo mã kết bạn của bạn, vui lòng thử lại sau giây lát.',
        };
      }

      if (code === ensuredMyCode) {
        return {
          ok: false,
          error: 'Đây là mã kết bạn của chính bạn. Hãy gửi mã này cho bạn bè nhé!',
        };
      }

      const targetCardPath = `friendCodes/${code}`;
      let targetUid = '';
      let targetName = 'Học viên';
      try {
        const snap = await getDoc(doc(db, 'friendCodes', code));
        if (!snap.exists()) {
          return {
            ok: false,
            error: `Không tìm thấy người học có mã "${code}". Kiểm tra lại mã nhé.`,
          };
        }
        const data = snap.data();
        targetUid = String(data.uid || '');
        targetName = sanitizeDisplayName(
          typeof data.displayName === 'string' ? data.displayName : 'Học viên'
        );
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, targetCardPath);
        return { ok: false, error: 'Không thể tra cứu mã kết bạn lúc này.' };
      }

      if (!targetUid || targetUid === uid) {
        return { ok: false, error: 'Bạn không thể tự kết bạn với chính mình.' };
      }

      const sortedUsers = [uid, targetUid].sort();
      const pairId = sortedUsers.join('_');

      const existing = friendshipsRef.current.find((f) => f.pairId === pairId);
      if (existing) {
        if (existing.status === 'accepted') {
          return { ok: false, error: `Bạn và ${targetName} đã là bạn bè rồi!` };
        }
        if (existing.requesterId === uid) {
          return {
            ok: false,
            error: `Bạn đã gửi lời mời kết bạn cho ${targetName} rồi.`,
          };
        }
        await acceptFriendRequest(pairId);
        return {
          ok: true,
          message: `Đã chấp nhận lời mời kết bạn từ ${targetName}!`,
        };
      }

      const friendshipPath = `friendships/${pairId}`;
      try {
        await setDoc(doc(db, 'friendships', pairId), {
          pairId,
          users: sortedUsers,
          requesterId: uid,
          recipientId: targetUid,
          requesterName: sanitizeDisplayName(cur.displayName),
          recipientName: targetName,
          requesterCode: ensuredMyCode,
          recipientCode: code,
          status: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, friendshipPath);
        return { ok: false, error: 'Không thể gửi lời mời lúc này.' };
      }

      trackTelemetry('friend_action');
      return {
        ok: true,
        message: `Đã gửi lời mời kết bạn tới ${targetName}!`,
      };
    },
    [
      user?.uid,
      user?.emailVerified,
      profileReady,
      syncMyFriendCodeCard,
      acceptFriendRequest,
    ]
  );

  const refreshFriendsStats = useCallback(async () => {
    const uid = user?.uid;
    if (!uid || !user.emailVerified || !profileReady) return;
    await loadAcceptedFriendCards(uid, friendshipsRef.current);
  }, [user?.uid, user?.emailVerified, profileReady, loadAcceptedFriendCards]);

  const incomingRequests = friendships.filter(
    (f) => f.status === 'pending' && f.recipientId === user?.uid
  );
  const outgoingRequests = friendships.filter(
    (f) => f.status === 'pending' && f.requesterId === user?.uid
  );

  return (
    <LearningContext.Provider
      value={{
        user,
        authReady,
        isSyncing,
        authError,
        profile,
        selectedLevel,
        setSelectedLevel,
        savedWords,
        attempts,
        memberships,
        activeGroupId,
        setActiveGroupId,
        activeGroup,
        activeGroupMembers,
        myFriendCode,
        incomingRequests,
        outgoingRequests,
        acceptedFriends,
        handleGoogleSignIn,
        handleSignOut,
        completeLesson,
        awardPracticeXp,
        markWordMastered,
        toggleBookmarkVocab,
        isVocabBookmarked,
        addCustomWord,
        updateSavedWord,
        cycleWordMastery,
        deleteSavedWord,
        setSpeechRate,
        setDailyGoalMinutes,
        createStudyGroup,
        joinStudyGroup,
        leaveStudyGroup,
        cheerGroupMember,
        sendFriendRequest,
        acceptFriendRequest,
        removeFriendship,
        refreshFriendsStats,
      }}
    >
      {children}
    </LearningContext.Provider>
  );
}

export function useLearning() {
  const ctx = useContext(LearningContext);
  if (!ctx) {
    throw new Error('useLearning must be used inside LearningProvider');
  }
  return ctx;
}
