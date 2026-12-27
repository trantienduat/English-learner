import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import type {
  LearningLevel,
  TopicCategory,
  VocabItem,
} from '../data/curriculum';
import {
  apiRequest,
  getStoredPreviewRole,
  openGoogleOAuthPopup,
  setStoredPreviewRole,
  type AppUser,
  type AuthMeResponse,
  type PreviewRole,
} from '../lib/api';
import { trackTelemetry } from '../lib/telemetry';

export type AccessStatus = 'checking' | 'unauthenticated' | 'allowed' | 'denied';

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

interface FullLearnerStateResponse {
  profile: LearnerProfile & { selectedLevel?: LearningLevel };
  savedWords: SavedWordEntry[];
  attempts: LessonAttemptEntry[];
  memberships: GroupMembershipEntry[];
  myFriendCode: string | null;
  friendships: FriendshipEntry[];
  acceptedFriends: FriendLeaderboardEntry[];
}

const VALID_LEVELS: ReadonlySet<LearningLevel> = new Set(['A0', 'A1', 'A2']);
const LOCAL_LEVEL_KEY = 'lingostep_selected_level_v1';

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

function sanitizeLevel(value: unknown): LearningLevel {
  return typeof value === 'string' && VALID_LEVELS.has(value as LearningLevel)
    ? (value as LearningLevel)
    : 'A0';
}

function loadSavedLevel(): LearningLevel {
  try {
    return sanitizeLevel(window.localStorage.getItem(LOCAL_LEVEL_KEY));
  } catch {
    return 'A0';
  }
}

interface LearningContextValue {
  user: AppUser | null;
  authReady: boolean;
  oauthConfigured: boolean;
  previewMode: boolean;
  previewRole: PreviewRole;
  switchPreviewRole: (role: PreviewRole) => Promise<void>;
  accessStatus: AccessStatus;
  recheckAccess: () => Promise<void>;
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
  const [user, setUser] = useState<AppUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [oauthConfigured, setOauthConfigured] = useState(true);
  const [previewMode, setPreviewMode] = useState(false);
  const [previewRole, setPreviewRole] = useState<PreviewRole>(() =>
    getStoredPreviewRole()
  );
  const [accessStatus, setAccessStatus] = useState<AccessStatus>('checking');
  const [isSyncing, setIsSyncing] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [profile, setProfile] = useState<LearnerProfile>(DEFAULT_PROFILE);
  const [selectedLevel, setSelectedLevelState] = useState<LearningLevel>(() =>
    loadSavedLevel()
  );
  const [savedWords, setSavedWords] = useState<SavedWordEntry[]>([]);
  const [attempts, setAttempts] = useState<LessonAttemptEntry[]>([]);

  const [memberships, setMemberships] = useState<GroupMembershipEntry[]>([]);
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);
  const [activeGroup, setActiveGroup] = useState<StudyGroupInfo | null>(null);
  const [activeGroupMembers, setActiveGroupMembers] = useState<GroupMemberEntry[]>(
    []
  );

  const [myFriendCode, setMyFriendCode] = useState<string | null>(null);
  const [friendships, setFriendships] = useState<FriendshipEntry[]>([]);
  const [acceptedFriends, setAcceptedFriends] = useState<FriendLeaderboardEntry[]>(
    []
  );

  const selectedLevelRef = useRef(selectedLevel);
  selectedLevelRef.current = selectedLevel;

  const speechDebounceRef = useRef<number | null>(null);

  const resetLearnerData = useCallback(() => {
    setProfile(DEFAULT_PROFILE);
    setSavedWords([]);
    setAttempts([]);
    setMemberships([]);
    setActiveGroupId(null);
    setActiveGroup(null);
    setActiveGroupMembers([]);
    setMyFriendCode(null);
    setFriendships([]);
    setAcceptedFriends([]);
  }, []);

  const loadLearnerState = useCallback(async () => {
    setIsSyncing(true);
    try {
      const data = await apiRequest<FullLearnerStateResponse>('/api/me/state');
      setProfile({
        displayName: data.profile.displayName,
        xp: data.profile.xp,
        streakDays: data.profile.streakDays,
        lastStudyDate: data.profile.lastStudyDate,
        dailyGoalMinutes: data.profile.dailyGoalMinutes,
        speechRate: data.profile.speechRate,
        completedLessonIds: data.profile.completedLessonIds,
        masteredWordIds: data.profile.masteredWordIds,
      });
      if (data.profile.selectedLevel) {
        const lv = sanitizeLevel(data.profile.selectedLevel);
        setSelectedLevelState(lv);
        try {
          window.localStorage.setItem(LOCAL_LEVEL_KEY, lv);
        } catch {
          // Ignore storage errors
        }
      }
      setSavedWords(data.savedWords || []);
      setAttempts(data.attempts || []);
      const list = data.memberships || [];
      setMemberships(list);
      setActiveGroupId((prev) => {
        if (prev && list.some((m) => m.groupId === prev)) return prev;
        return list[0]?.groupId ?? null;
      });
      setMyFriendCode(data.myFriendCode || null);
      setFriendships(data.friendships || []);
      setAcceptedFriends(data.acceptedFriends || []);
    } catch (err) {
      console.error('Failed to load learner state:', err);
    } finally {
      setIsSyncing(false);
    }
  }, []);

  const fetchAuthStatus = useCallback(async () => {
    try {
      const res = await apiRequest<AuthMeResponse>('/api/auth/me');
      setOauthConfigured(res.oauthConfigured);
      setPreviewMode(Boolean(res.previewMode));
      setAuthReady(true);

      if (!res.authenticated || !res.user) {
        setUser(null);
        setAccessStatus('unauthenticated');
        resetLearnerData();
        return;
      }

      setUser(res.user);
      if (res.user.allowed) {
        setAccessStatus('allowed');
        await loadLearnerState();
      } else {
        setAccessStatus('denied');
        resetLearnerData();
      }
    } catch {
      setAuthReady(true);
      setUser(null);
      setAccessStatus('unauthenticated');
    }
  }, [loadLearnerState, resetLearnerData]);

  useEffect(() => {
    void fetchAuthStatus();
  }, [fetchAuthStatus]);

  const recheckAccess = useCallback(async () => {
    setAccessStatus('checking');
    await fetchAuthStatus();
  }, [fetchAuthStatus]);

  // Load active study group leaderboard whenever activeGroupId changes
  const fetchActiveGroup = useCallback(async (groupId: string) => {
    try {
      const data = await apiRequest<{
        group: StudyGroupInfo;
        members: GroupMemberEntry[];
      }>(`/api/groups/${encodeURIComponent(groupId)}`);
      setActiveGroup(data.group);
      setActiveGroupMembers(data.members || []);
    } catch {
      setActiveGroup(null);
      setActiveGroupMembers([]);
    }
  }, []);

  useEffect(() => {
    if (accessStatus !== 'allowed' || !activeGroupId) {
      setActiveGroup(null);
      setActiveGroupMembers([]);
      return;
    }
    void fetchActiveGroup(activeGroupId);
  }, [accessStatus, activeGroupId, fetchActiveGroup]);

  const handleGoogleSignIn = useCallback(async () => {
    setAuthError(null);
    const result = await openGoogleOAuthPopup();
    if (!result.ok) {
      setAuthError(
        result.error ||
          'Không thể đăng nhập bằng Google lúc này. Vui lòng thử lại.'
      );
      return;
    }
    setAccessStatus('checking');
    await fetchAuthStatus();
  }, [fetchAuthStatus]);

  const switchPreviewRole = useCallback(
    async (role: PreviewRole) => {
      setStoredPreviewRole(role);
      setPreviewRole(role);
      setAuthError(null);
      setAccessStatus('checking');
      await fetchAuthStatus();
    },
    [fetchAuthStatus]
  );

  const handleSignOut = useCallback(async () => {
    setAuthError(null);
    if (previewMode) {
      setStoredPreviewRole('signed_out');
      setPreviewRole('signed_out');
    }
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Clear client state even if server call fails
    }
    setUser(null);
    setAccessStatus('unauthenticated');
    resetLearnerData();
  }, [previewMode, resetLearnerData]);

  const setSelectedLevel = useCallback(
    (level: LearningLevel) => {
      const safe = sanitizeLevel(level);
      setSelectedLevelState(safe);
      try {
        window.localStorage.setItem(LOCAL_LEVEL_KEY, safe);
      } catch {
        // Ignore storage errors
      }
      if (accessStatus === 'allowed') {
        void apiRequest('/api/me/preferences', {
          method: 'PATCH',
          body: JSON.stringify({ selectedLevel: safe }),
        }).catch(() => {});
      }
    },
    [accessStatus]
  );

  const completeLesson = useCallback(
    async (lessonId: string, score: number, xpEarned: number) => {
      trackTelemetry('lesson_complete', { level: selectedLevelRef.current });
      const data = await apiRequest<{
        profile: LearnerProfile;
        attempt: LessonAttemptEntry;
      }>('/api/me/lessons/complete', {
        method: 'POST',
        body: JSON.stringify({ lessonId, score, xpEarned }),
      });
      setProfile(data.profile);
      setAttempts((prev) => [data.attempt, ...prev].slice(0, 30));
      if (activeGroupId) {
        void fetchActiveGroup(activeGroupId);
      }
    },
    [activeGroupId, fetchActiveGroup]
  );

  const awardPracticeXp = useCallback(
    async (xpGain: number, activityKey?: string) => {
      trackTelemetry('practice_xp', { level: selectedLevelRef.current });
      const data = await apiRequest<{ profile: LearnerProfile }>(
        '/api/me/practice-xp',
        {
          method: 'POST',
          body: JSON.stringify({ xpGain, activityKey }),
        }
      );
      setProfile(data.profile);
    },
    []
  );

  const markWordMastered = useCallback(
    async (wordId: string, awardXp = true) => {
      const data = await apiRequest<{ profile: LearnerProfile }>(
        '/api/me/mastered-words',
        {
          method: 'POST',
          body: JSON.stringify({ wordId, awardXp }),
        }
      );
      setProfile(data.profile);
    },
    []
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
      const existing = savedWords.find(
        (w) =>
          w.id === vocab.id ||
          w.term.trim().toLowerCase() === vocab.term.trim().toLowerCase()
      );
      if (existing) {
        setSavedWords((prev) => prev.filter((w) => w.id !== existing.id));
        await apiRequest(`/api/words/${encodeURIComponent(existing.id)}`, {
          method: 'DELETE',
        });
        return false;
      }

      const data = await apiRequest<{ word: SavedWordEntry }>('/api/words', {
        method: 'POST',
        body: JSON.stringify({
          id: vocab.id,
          term: vocab.term,
          ipa: vocab.ipa,
          meaning: vocab.meaning,
          example: vocab.example,
          category: vocab.category,
          masteryLevel: 1,
        }),
      });
      setSavedWords((prev) => [
        data.word,
        ...prev.filter((w) => w.id !== data.word.id),
      ]);
      return true;
    },
    [savedWords]
  );

  const addCustomWord = useCallback(
    async (input: {
      term: string;
      ipa: string;
      meaning: string;
      example: string;
      category: TopicCategory;
    }) => {
      const data = await apiRequest<{ word: SavedWordEntry }>('/api/words', {
        method: 'POST',
        body: JSON.stringify({ ...input, masteryLevel: 0 }),
      });
      setSavedWords((prev) => [data.word, ...prev]);
    },
    []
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
      setSavedWords((prev) =>
        prev.map((w) =>
          w.id === wordId
            ? {
                ...w,
                term: input.term.trim().slice(0, 80),
                ipa: input.ipa.trim().slice(0, 80),
                meaning: input.meaning.trim().slice(0, 160),
                example: input.example.trim().slice(0, 240),
                category: input.category,
                updatedAtMs: Date.now(),
              }
            : w
        )
      );
      await apiRequest(`/api/words/${encodeURIComponent(wordId)}`, {
        method: 'PUT',
        body: JSON.stringify(input),
      });
    },
    []
  );

  const cycleWordMastery = useCallback(
    async (wordId: string, nextLevel: number) => {
      const safe = Math.max(0, Math.min(3, Math.round(nextLevel)));
      setSavedWords((prev) =>
        prev.map((w) =>
          w.id === wordId ? { ...w, masteryLevel: safe, updatedAtMs: Date.now() } : w
        )
      );
      await apiRequest(`/api/words/${encodeURIComponent(wordId)}/mastery`, {
        method: 'PATCH',
        body: JSON.stringify({ masteryLevel: safe }),
      });
    },
    []
  );

  const deleteSavedWord = useCallback(async (wordId: string) => {
    setSavedWords((prev) => prev.filter((w) => w.id !== wordId));
    await apiRequest(`/api/words/${encodeURIComponent(wordId)}`, {
      method: 'DELETE',
    });
  }, []);

  const setSpeechRate = useCallback((rate: number) => {
    const safe = Math.max(0.5, Math.min(1.5, Number(rate.toFixed(2))));
    setProfile((prev) => ({ ...prev, speechRate: safe }));
    if (speechDebounceRef.current !== null) {
      window.clearTimeout(speechDebounceRef.current);
    }
    speechDebounceRef.current = window.setTimeout(() => {
      void apiRequest('/api/me/preferences', {
        method: 'PATCH',
        body: JSON.stringify({ speechRate: safe }),
      }).catch(() => {});
    }, 350);
  }, []);

  const setDailyGoalMinutes = useCallback(async (minutes: number) => {
    const safe = Math.max(5, Math.min(120, Math.round(minutes)));
    setProfile((prev) => ({ ...prev, dailyGoalMinutes: safe }));
    await apiRequest('/api/me/preferences', {
      method: 'PATCH',
      body: JSON.stringify({ dailyGoalMinutes: safe }),
    });
  }, []);

  const createStudyGroup = useCallback(
    async (
      name: string,
      weeklyGoalXp: number
    ): Promise<{ ok: boolean; groupId?: string; error?: string }> => {
      try {
        const data = await apiRequest<{
          ok: true;
          group: StudyGroupInfo;
          membership: GroupMembershipEntry;
        }>('/api/groups', {
          method: 'POST',
          body: JSON.stringify({ name, weeklyGoalXp }),
        });
        setMemberships((prev) => [
          data.membership,
          ...prev.filter((m) => m.groupId !== data.membership.groupId),
        ]);
        setActiveGroupId(data.group.groupId);
        void fetchActiveGroup(data.group.groupId);
        trackTelemetry('friend_action');
        return { ok: true, groupId: data.group.groupId };
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error ? err.message : 'Không thể tạo nhóm lúc này.',
        };
      }
    },
    [fetchActiveGroup]
  );

  const joinStudyGroup = useCallback(
    async (
      rawCode: string
    ): Promise<{ ok: boolean; groupId?: string; error?: string }> => {
      try {
        const data = await apiRequest<{
          ok: true;
          group: StudyGroupInfo;
          membership: GroupMembershipEntry;
        }>('/api/groups/join', {
          method: 'POST',
          body: JSON.stringify({ code: rawCode }),
        });
        setMemberships((prev) => [
          data.membership,
          ...prev.filter((m) => m.groupId !== data.membership.groupId),
        ]);
        setActiveGroupId(data.group.groupId);
        void fetchActiveGroup(data.group.groupId);
        trackTelemetry('friend_action');
        return { ok: true, groupId: data.group.groupId };
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error ? err.message : 'Không thể tham gia nhóm lúc này.',
        };
      }
    },
    [fetchActiveGroup]
  );

  const leaveStudyGroup = useCallback(async (groupId: string) => {
    await apiRequest(`/api/groups/${encodeURIComponent(groupId)}/leave`, {
      method: 'DELETE',
    });
    setMemberships((prev) => {
      const next = prev.filter((m) => m.groupId !== groupId);
      setActiveGroupId((cur) => (cur === groupId ? next[0]?.groupId ?? null : cur));
      return next;
    });
  }, []);

  const cheerGroupMember = useCallback(
    async (groupId: string, memberUid: string) => {
      setActiveGroupMembers((prev) =>
        prev.map((m) =>
          m.uid === memberUid ? { ...m, cheers: m.cheers + 1 } : m
        )
      );
      await apiRequest(
        `/api/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(
          memberUid
        )}/cheer`,
        { method: 'POST' }
      );
      trackTelemetry('friend_action');
    },
    []
  );

  const sendFriendRequest = useCallback(
    async (
      rawCode: string
    ): Promise<{ ok: boolean; message?: string; error?: string }> => {
      try {
        const data = await apiRequest<{
          ok: true;
          message: string;
          friendships: FriendshipEntry[];
          acceptedFriends: FriendLeaderboardEntry[];
        }>('/api/friends/request', {
          method: 'POST',
          body: JSON.stringify({ code: rawCode }),
        });
        setFriendships(data.friendships || []);
        setAcceptedFriends(data.acceptedFriends || []);
        trackTelemetry('friend_action');
        return { ok: true, message: data.message };
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'Không thể gửi lời mời kết bạn lúc này.',
        };
      }
    },
    []
  );

  const acceptFriendRequest = useCallback(async (pairId: string) => {
    const data = await apiRequest<{
      friendships: FriendshipEntry[];
      acceptedFriends: FriendLeaderboardEntry[];
    }>(`/api/friends/${encodeURIComponent(pairId)}/accept`, {
      method: 'POST',
    });
    setFriendships(data.friendships || []);
    setAcceptedFriends(data.acceptedFriends || []);
    trackTelemetry('friend_action');
  }, []);

  const removeFriendship = useCallback(async (pairId: string) => {
    const data = await apiRequest<{
      friendships: FriendshipEntry[];
      acceptedFriends: FriendLeaderboardEntry[];
    }>(`/api/friends/${encodeURIComponent(pairId)}`, {
      method: 'DELETE',
    });
    setFriendships(data.friendships || []);
    setAcceptedFriends(data.acceptedFriends || []);
  }, []);

  const refreshFriendsStats = useCallback(async () => {
    const data = await apiRequest<{
      friendships: FriendshipEntry[];
      acceptedFriends: FriendLeaderboardEntry[];
    }>('/api/friends/stats');
    setFriendships(data.friendships || []);
    setAcceptedFriends(data.acceptedFriends || []);
    if (activeGroupId) {
      await fetchActiveGroup(activeGroupId);
    }
  }, [activeGroupId, fetchActiveGroup]);

  const uid = user?.uid ?? '';
  const incomingRequests = friendships.filter(
    (f) => f.status === 'pending' && f.recipientId === uid
  );
  const outgoingRequests = friendships.filter(
    (f) => f.status === 'pending' && f.requesterId === uid
  );

  return (
    <LearningContext.Provider
      value={{
        user,
        authReady,
        oauthConfigured,
        previewMode,
        previewRole,
        switchPreviewRole,
        accessStatus,
        recheckAccess,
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

export function useLearning(): LearningContextValue {
  const ctx = useContext(LearningContext);
  if (!ctx) {
    throw new Error('useLearning must be used inside LearningProvider');
  }
  return ctx;
}
