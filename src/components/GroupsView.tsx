import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Flame,
  HeartHandshake,
  LogOut,
  Plus,
  RefreshCw,
  Trophy,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useLearning } from '../context/LearningContext';

const WEEKLY_GOAL_OPTIONS = [100, 200, 350, 500];

type SocialSubTab = 'friends' | 'groups';

function GoogleMark() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="w-4 h-4 shrink-0"
    >
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.93-2.9l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.1A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.3A7.2 7.2 0 0 1 4.9 12c0-.8.14-1.57.38-2.3V6.6H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.4l4-3.1Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.6l4 3.1c.95-2.84 3.6-4.95 6.72-4.95Z"
      />
    </svg>
  );
}

export function GroupsView() {
  const {
    user,
    profile,
    selectedLevel,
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
    createStudyGroup,
    joinStudyGroup,
    leaveStudyGroup,
    cheerGroupMember,
    sendFriendRequest,
    acceptFriendRequest,
    removeFriendship,
    refreshFriendsStats,
  } = useLearning();

  const [subTab, setSubTab] = useState<SocialSubTab>('friends');

  // Add Friend states
  const [friendCodeInput, setFriendCodeInput] = useState('');
  const [friendBusy, setFriendBusy] = useState(false);
  const [friendError, setFriendError] = useState<string | null>(null);
  const [friendSuccess, setFriendSuccess] = useState<string | null>(null);
  const [copiedMyCode, setCopiedMyCode] = useState(false);
  const [refreshingFriends, setRefreshingFriends] = useState(false);
  const [confirmUnfriendPairId, setConfirmUnfriendPairId] = useState<
    string | null
  >(null);

  // Study Group states
  const [panel, setPanel] = useState<'none' | 'create' | 'join'>('none');
  const [groupName, setGroupName] = useState('');
  const [weeklyGoal, setWeeklyGoal] = useState(200);
  const [joinCode, setJoinCode] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [cheeredUid, setCheeredUid] = useState<string | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);

  const friendsLeaderboard = useMemo(() => {
    if (!user) return [];
    const meRow = {
      pairId: 'self',
      uid: user.uid,
      friendCode: myFriendCode || '',
      displayName: profile.displayName,
      level: selectedLevel,
      xp: profile.xp,
      streakDays: profile.streakDays,
      completedLessons: profile.completedLessonIds.length,
      isMe: true,
    };
    const others = acceptedFriends.map((f) => ({ ...f, isMe: false }));
    return [meRow, ...others].sort(
      (a, b) => b.xp - a.xp || b.streakDays - a.streakDays
    );
  }, [
    user,
    myFriendCode,
    profile.displayName,
    profile.xp,
    profile.streakDays,
    profile.completedLessonIds.length,
    selectedLevel,
    acceptedFriends,
  ]);

  const handleCopyMyFriendCode = async () => {
    if (!myFriendCode) return;
    try {
      await navigator.clipboard.writeText(myFriendCode);
      setCopiedMyCode(true);
      window.setTimeout(() => setCopiedMyCode(false), 2000);
    } catch {
      setCopiedMyCode(false);
    }
  };

  const handleAddFriendSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFriendError(null);
    setFriendSuccess(null);
    setFriendBusy(true);
    try {
      const res = await sendFriendRequest(friendCodeInput);
      if (!res.ok) {
        setFriendError(res.error || 'Không thể gửi lời mời kết bạn.');
      } else {
        setFriendCodeInput('');
        setFriendSuccess(res.message || 'Đã gửi lời mời kết bạn!');
      }
    } finally {
      setFriendBusy(false);
    }
  };

  const handleRefreshFriends = async () => {
    setRefreshingFriends(true);
    try {
      await refreshFriendsStats();
    } finally {
      window.setTimeout(() => setRefreshingFriends(false), 350);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    setBusy(true);
    try {
      const res = await createStudyGroup(groupName, weeklyGoal);
      if (!res.ok) {
        setActionError(res.error || 'Không thể tạo nhóm.');
      } else {
        setGroupName('');
        setPanel('none');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    setBusy(true);
    try {
      const res = await joinStudyGroup(joinCode);
      if (!res.ok) {
        setActionError(res.error || 'Không thể tham gia nhóm.');
      } else {
        setJoinCode('');
        setPanel('none');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCopyGroupCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      setCopiedCode(false);
    }
  };

  const handleCheer = async (memberUid: string) => {
    if (!activeGroupId) return;
    setCheeredUid(memberUid);
    await cheerGroupMember(activeGroupId, memberUid);
    window.setTimeout(() => setCheeredUid(null), 900);
  };

  const handleLeave = async () => {
    if (!activeGroupId) return;
    setConfirmLeave(false);
    await leaveStudyGroup(activeGroupId);
  };

  if (!user) {
    return (
      <div className="max-w-[640px] mx-auto px-5 sm:px-8 py-12">
        <section className="bg-white border border-slate-200 rounded-2xl p-8 sm:p-10 text-center space-y-6">
          <div className="w-14 h-14 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
            <Users className="w-7 h-7" />
          </div>
          <div className="space-y-2">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900">
              Kết bạn & Thi đua tiếng Anh
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed max-w-md mx-auto">
              Đăng nhập bằng Google để nhận mã kết bạn riêng, thêm bạn bè (Add Fr)
              và lập nhóm cùng đua điểm XP mỗi ngày.
            </p>
          </div>
          <div className="flex justify-center">
            <button
              type="button"
              onClick={handleGoogleSignIn}
              className="inline-flex items-center gap-2.5 px-6 py-3 text-sm font-bold text-slate-800 bg-white hover:bg-slate-50 border-2 border-slate-300 border-b-4 rounded-xl active:border-b-2 active:translate-y-0.5 transition-all"
            >
              <GoogleMark />
              <span>Đăng nhập bằng Google</span>
            </button>
          </div>
        </section>
      </div>
    );
  }

  const totalGroupXp = activeGroupMembers.reduce((sum, m) => sum + m.xp, 0);
  const groupGoal = activeGroup?.weeklyGoalXp || 200;
  const groupGoalRatio = Math.min(1, totalGroupXp / Math.max(1, groupGoal));

  return (
    <div className="max-w-[860px] mx-auto px-5 sm:px-8 py-6 sm:py-8 space-y-6">
      {/* Header + 2-Tab Switcher (Bạn bè / Nhóm thi đua) */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900">
            Bạn bè & Thi đua
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Kết bạn bằng mã cá nhân hoặc tạo nhóm để cùng nhau đua XP và giữ chuỗi ngày học.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Chế độ bạn bè và nhóm"
          className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'friends'}
            onClick={() => setSubTab('friends')}
            className={`px-4 py-2 text-sm font-semibold rounded-lg transition-colors whitespace-nowrap ${
              subTab === 'friends'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Bạn bè
            {incomingRequests.length > 0 ? ` (${incomingRequests.length})` : ''}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'groups'}
            onClick={() => setSubTab('groups')}
            className={`px-4 py-2 text-sm font-semibold rounded-lg transition-colors whitespace-nowrap ${
              subTab === 'groups'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Nhóm thi đua
            {memberships.length > 0 ? ` (${memberships.length})` : ''}
          </button>
        </div>
      </div>

      {/* TAB 1: ADD FRIEND & FRIENDS LEADERBOARD */}
      {subTab === 'friends' ? (
        <div className="space-y-6">
          {/* My Friend Code + Add Friend Input Card */}
          <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200">
              <div>
                <p className="text-xs font-bold text-slate-500">
                  Mã kết bạn của bạn
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  Gửi mã này cho bạn bè để họ thêm bạn vào danh sách thi đua
                </p>
              </div>

              <div className="px-3.5 py-2 bg-slate-100 rounded-xl flex items-center gap-3">
                <span className="text-base sm:text-lg font-mono font-extrabold tracking-widest text-slate-900">
                  {myFriendCode || 'Đang tạo...'}
                </span>
                <button
                  type="button"
                  disabled={!myFriendCode}
                  onClick={handleCopyMyFriendCode}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-sky-700 bg-white hover:bg-sky-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  {copiedMyCode ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                      Đã chép
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Chép mã
                    </>
                  )}
                </button>
              </div>
            </div>

            <form onSubmit={handleAddFriendSubmit} className="space-y-3">
              <label
                htmlFor="add-friend-code"
                className="block text-sm font-extrabold text-slate-900"
              >
                Kết bạn mới (Add Fr)
              </label>

              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  id="add-friend-code"
                  type="text"
                  required
                  maxLength={12}
                  value={friendCodeInput}
                  onChange={(e) => {
                    setFriendCodeInput(e.target.value.toUpperCase());
                    setFriendError(null);
                    setFriendSuccess(null);
                  }}
                  placeholder="Nhập mã bạn bè (VD: FR7K2M9A)"
                  className="flex-1 px-4 py-2.5 text-base font-mono uppercase tracking-widest border border-slate-300 rounded-xl focus:outline-none focus:border-emerald-600"
                />
                <button
                  type="submit"
                  disabled={friendBusy}
                  className="inline-flex items-center justify-center gap-1.5 px-6 py-2.5 text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-xl border-b-4 border-emerald-800 active:border-b-0 active:translate-y-0.5 transition-all whitespace-nowrap"
                >
                  <UserPlus className="w-4 h-4" />
                  {friendBusy ? 'Đang gửi...' : 'Gửi lời mời'}
                </button>
              </div>

              {friendError && (
                <p role="alert" className="text-sm text-red-600 font-medium">
                  {friendError}
                </p>
              )}
              {friendSuccess && (
                <p
                  role="status"
                  className="text-sm text-emerald-700 font-semibold flex items-center gap-1.5"
                >
                  <UserCheck className="w-4 h-4 shrink-0" />
                  <span>{friendSuccess}</span>
                </p>
              )}
            </form>
          </section>

          {/* Pending Requests (Incoming + Outgoing) */}
          {(incomingRequests.length > 0 || outgoingRequests.length > 0) && (
            <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200">
                <h2 className="text-base font-extrabold text-slate-900">
                  Lời mời kết bạn
                </h2>
              </div>

              <div className="divide-y divide-slate-200">
                {incomingRequests.map((req) => (
                  <div
                    key={req.pairId}
                    className="px-6 py-4 flex flex-wrap items-center justify-between gap-3 bg-sky-50/40"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">
                        {req.requesterName}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Muốn kết bạn · Mã{' '}
                        <span className="font-mono font-semibold">
                          {req.requesterCode}
                        </span>
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => acceptFriendRequest(req.pairId)}
                        className="inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Chấp nhận
                      </button>
                      <button
                        type="button"
                        onClick={() => removeFriendship(req.pairId)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-600 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg"
                      >
                        <X className="w-3.5 h-3.5" />
                        Từ chối
                      </button>
                    </div>
                  </div>
                ))}

                {outgoingRequests.map((req) => (
                  <div
                    key={req.pairId}
                    className="px-6 py-4 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">
                        {req.recipientName}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Đang chờ chấp nhận · Mã{' '}
                        <span className="font-mono font-semibold">
                          {req.recipientCode}
                        </span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeFriendship(req.pairId)}
                      className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-red-600 bg-slate-100 hover:bg-red-50 rounded-lg transition-colors whitespace-nowrap"
                    >
                      Hủy lời mời
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Friends Leaderboard */}
          <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">
                  Bảng xếp hạng bạn bè ({acceptedFriends.length} bạn)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  So điểm XP, trình độ hiện tại và chuỗi ngày học với bạn bè
                </p>
              </div>
              <button
                type="button"
                onClick={handleRefreshFriends}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${
                    refreshingFriends ? 'animate-spin' : ''
                  }`}
                />
                Cập nhật
              </button>
            </div>

            <div className="divide-y divide-slate-200">
              {friendsLeaderboard.map((entry, idx) => {
                const rank = idx + 1;
                const rankColor =
                  rank === 1
                    ? 'text-amber-600 font-extrabold'
                    : rank === 2
                    ? 'text-slate-600 font-bold'
                    : rank === 3
                    ? 'text-orange-700 font-bold'
                    : 'text-slate-400 font-semibold';
                const confirming = confirmUnfriendPairId === entry.pairId;

                return (
                  <div
                    key={entry.uid}
                    className={`px-6 py-4 flex items-center justify-between gap-4 ${
                      entry.isMe ? 'bg-emerald-50/50' : 'bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-4 min-w-0">
                      <span
                        className={`w-7 text-center font-mono tabular-nums text-lg shrink-0 ${rankColor}`}
                      >
                        #{rank}
                      </span>

                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="text-base font-bold text-slate-900 truncate">
                            {entry.displayName}
                          </p>
                          {entry.isMe && (
                            <span className="text-xs font-bold text-emerald-700">
                              (Bạn)
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 flex items-center flex-wrap gap-2 mt-0.5">
                          <span className="font-semibold text-slate-700">
                            Level {entry.level}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                            <Flame className="w-3.5 h-3.5 text-amber-500" />
                            {entry.streakDays} ngày
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {entry.completedLessons} bài
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-base sm:text-lg font-extrabold font-mono tabular-nums text-slate-900">
                        {entry.xp} XP
                      </span>

                      {!entry.isMe &&
                        (confirming ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmUnfriendPairId(null);
                                removeFriendship(entry.pairId);
                              }}
                              className="px-2.5 py-1 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-lg"
                            >
                              Xóa bạn
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmUnfriendPairId(null)}
                              className="px-2 py-1 text-xs font-semibold text-slate-600 hover:text-slate-900"
                            >
                              Hủy
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            title="Hủy kết bạn"
                            aria-label={`Hủy kết bạn với ${entry.displayName}`}
                            onClick={() =>
                              setConfirmUnfriendPairId(entry.pairId)
                            }
                            className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                          >
                            <UserMinus className="w-4 h-4" />
                          </button>
                        ))}
                    </div>
                  </div>
                );
              })}
            </div>

            {acceptedFriends.length === 0 && (
              <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 text-xs text-slate-600">
                Bạn chưa kết bạn với ai. Hãy chép mã{' '}
                <strong className="font-mono text-slate-900">
                  {myFriendCode || '...'}
                </strong>{' '}
                gửi cho bạn bè, hoặc nhập mã của bạn ấy ở ô phía trên để cùng đua điểm!
              </div>
            )}
          </section>
        </div>
      ) : (
        /* TAB 2: STUDY GROUPS COMPETITION */
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => {
                setActionError(null);
                setPanel((p) => (p === 'join' ? 'none' : 'join'));
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl whitespace-nowrap"
            >
              <UserPlus className="w-4 h-4" />
              Nhập mã nhóm
            </button>
            <button
              type="button"
              onClick={() => {
                setActionError(null);
                setPanel((p) => (p === 'create' ? 'none' : 'create'));
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl border-b-4 border-emerald-800 active:border-b-0 active:translate-y-0.5 transition-all whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Tạo nhóm
            </button>
          </div>

          {/* Inline Create Group Form */}
          {panel === 'create' && (
            <form
              onSubmit={handleCreateSubmit}
              className="bg-white border-2 border-emerald-200 rounded-2xl p-6 space-y-4"
            >
              <h2 className="text-base font-extrabold text-slate-900">
                Tạo nhóm học cùng bạn bè
              </h2>

              {actionError && (
                <p role="alert" className="text-sm text-red-600 font-medium">
                  {actionError}
                </p>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="new-group-name"
                    className="block text-xs font-bold text-slate-700"
                  >
                    Tên nhóm *
                  </label>
                  <input
                    id="new-group-name"
                    type="text"
                    required
                    minLength={2}
                    maxLength={60}
                    value={groupName}
                    onChange={(e) => setGroupName(e.target.value)}
                    placeholder="Ví dụ: Hội cày tiếng Anh 9h tối"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-emerald-600"
                  />
                </div>

                <div className="space-y-1.5">
                  <p className="text-xs font-bold text-slate-700">
                    Mục tiêu XP cả nhóm
                  </p>
                  <div className="grid grid-cols-4 gap-1.5 p-1 bg-slate-100 rounded-xl">
                    {WEEKLY_GOAL_OPTIONS.map((g) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => setWeeklyGoal(g)}
                        className={`py-2 text-xs font-mono font-bold rounded-lg transition-colors ${
                          weeklyGoal === g
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {g}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setPanel('none')}
                  className="px-4 py-2 text-sm font-semibold text-slate-600 hover:text-slate-900"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2 text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-xl"
                >
                  {busy ? 'Đang tạo...' : 'Tạo nhóm ngay'}
                </button>
              </div>
            </form>
          )}

          {/* Inline Join Group Form */}
          {panel === 'join' && (
            <form
              onSubmit={handleJoinSubmit}
              className="bg-white border-2 border-sky-200 rounded-2xl p-6 space-y-4"
            >
              <h2 className="text-base font-extrabold text-slate-900">
                Tham gia nhóm bằng mã mời
              </h2>

              {actionError && (
                <p role="alert" className="text-sm text-red-600 font-medium">
                  {actionError}
                </p>
              )}

              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  type="text"
                  required
                  maxLength={12}
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="Nhập mã 6 ký tự (VD: ABC123)"
                  aria-label="Mã mời nhóm"
                  className="flex-1 px-4 py-2.5 text-base font-mono uppercase tracking-widest border border-slate-300 rounded-xl focus:outline-none focus:border-sky-600"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="px-6 py-2.5 text-sm font-bold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-xl whitespace-nowrap"
                >
                  {busy ? 'Đang vào...' : 'Vào nhóm'}
                </button>
              </div>
            </form>
          )}

          {/* Empty State when user hasn't joined any group yet */}
          {memberships.length === 0 ? (
            <section className="bg-white border border-slate-200 rounded-2xl p-8 sm:p-10 text-center space-y-4">
              <Trophy className="w-10 h-10 text-amber-500 mx-auto" />
              <h2 className="text-xl font-extrabold text-slate-900">
                Bạn chưa tham gia nhóm thi đua nào
              </h2>
              <p className="text-sm text-slate-600 max-w-md mx-auto">
                Hãy tạo nhóm đầu tiên của bạn rồi gửi mã mời 6 ký tự cho bạn bè,
                hoặc nhập mã nhóm mà bạn của bạn đã tạo.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => setPanel('create')}
                  className="px-5 py-2.5 text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl border-b-4 border-emerald-800"
                >
                  Tạo nhóm ngay
                </button>
                <button
                  type="button"
                  onClick={() => setPanel('join')}
                  className="px-5 py-2.5 text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl"
                >
                  Nhập mã mời
                </button>
              </div>
            </section>
          ) : (
            <div className="space-y-5">
              {/* Group Switcher if user joined multiple groups */}
              {memberships.length > 1 && (
                <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-200/70 rounded-xl w-fit">
                  {memberships.map((m) => (
                    <button
                      key={m.groupId}
                      type="button"
                      onClick={() => {
                        setActiveGroupId(m.groupId);
                        setConfirmLeave(false);
                      }}
                      className={`px-3.5 py-1.5 text-xs font-bold rounded-lg transition-colors whitespace-nowrap ${
                        activeGroupId === m.groupId
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {m.groupName}
                    </button>
                  ))}
                </div>
              )}

              {/* Active Group Overview + Invite Code + Live Leaderboard */}
              {activeGroup && (
                <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                  {/* Group Header & Invite Code */}
                  <div className="p-6 border-b border-slate-200 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div>
                        <p className="text-xs text-slate-500">
                          Bảng xếp hạng trực tiếp · {activeGroupMembers.length}{' '}
                          thành viên
                        </p>
                        <h2 className="text-2xl font-extrabold text-slate-900 mt-0.5">
                          {activeGroup.name}
                        </h2>
                      </div>

                      <div className="flex items-center gap-2">
                        <div className="px-3.5 py-2 bg-slate-100 rounded-xl flex items-center gap-2.5">
                          <span className="text-xs text-slate-500">Mã mời:</span>
                          <span className="text-base font-mono font-bold tracking-widest text-slate-900">
                            {activeGroup.groupId}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              handleCopyGroupCode(activeGroup.groupId)
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-sky-700 bg-white hover:bg-sky-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap"
                          >
                            {copiedCode ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                                Đã chép
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                Chép mã
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Shared Group Weekly Goal Bar */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-700">
                          Mục tiêu chung của nhóm
                        </span>
                        <span className="font-mono tabular-nums font-bold text-emerald-700">
                          {totalGroupXp} / {groupGoal} XP
                        </span>
                      </div>
                      <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-emerald-500 rounded-full transition-transform duration-300 origin-left"
                          style={{
                            transform: `scaleX(${Math.max(0.03, groupGoalRatio)})`,
                          }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Ranked Members List */}
                  <div className="divide-y divide-slate-200">
                    {activeGroupMembers.map((member, idx) => {
                      const rank = idx + 1;
                      const isMe = member.uid === user.uid;
                      const rankColor =
                        rank === 1
                          ? 'text-amber-600 font-extrabold'
                          : rank === 2
                          ? 'text-slate-600 font-bold'
                          : rank === 3
                          ? 'text-orange-700 font-bold'
                          : 'text-slate-400 font-semibold';

                      return (
                        <div
                          key={member.uid}
                          className={`px-6 py-4 flex items-center justify-between gap-4 ${
                            isMe ? 'bg-emerald-50/50' : 'bg-white'
                          }`}
                        >
                          <div className="flex items-center gap-4 min-w-0">
                            <span
                              className={`w-7 text-center font-mono tabular-nums text-lg shrink-0 ${rankColor}`}
                            >
                              #{rank}
                            </span>

                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <p className="text-base font-bold text-slate-900 truncate">
                                  {member.displayName}
                                </p>
                                {isMe && (
                                  <span className="text-xs font-bold text-emerald-700">
                                    (Bạn)
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-slate-500 flex items-center gap-2 mt-0.5">
                                <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                                  <Flame className="w-3.5 h-3.5 text-amber-500" />
                                  {member.streakDays} ngày
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums">
                                  {member.completedLessons} bài
                                </span>
                                {member.cheers > 0 && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono tabular-nums text-sky-700">
                                      {member.cheers} lời cổ vũ
                                    </span>
                                  </>
                                )}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-3 shrink-0">
                            <span className="text-base sm:text-lg font-extrabold font-mono tabular-nums text-slate-900">
                              {member.xp} XP
                            </span>

                            {!isMe && (
                              <button
                                type="button"
                                onClick={() => handleCheer(member.uid)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 rounded-lg transition-colors whitespace-nowrap"
                              >
                                <HeartHandshake className="w-3.5 h-3.5" />
                                {cheeredUid === member.uid
                                  ? 'Đã cổ vũ!'
                                  : 'Cổ vũ'}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Footer Action: Leave Group */}
                  <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-4 text-xs">
                    <span className="text-slate-500">
                      Điểm của bạn ({profile.xp} XP) tự động cập nhật khi bạn học
                      xong.
                    </span>

                    {confirmLeave ? (
                      <div className="flex items-center gap-2">
                        <span className="text-red-700 font-semibold">
                          Xác nhận rời nhóm?
                        </span>
                        <button
                          type="button"
                          onClick={handleLeave}
                          className="px-2.5 py-1 font-bold text-white bg-red-600 hover:bg-red-700 rounded-lg"
                        >
                          Rời ngay
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmLeave(false)}
                          className="px-2.5 py-1 font-semibold text-slate-600 hover:text-slate-900"
                        >
                          Hủy
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmLeave(true)}
                        className="inline-flex items-center gap-1 font-semibold text-slate-500 hover:text-red-600 transition-colors whitespace-nowrap"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        Rời nhóm
                      </button>
                    )}
                  </div>
                </section>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
