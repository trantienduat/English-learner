import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';

export type LearningLevel = 'A0' | 'A1' | 'A2';

export interface DbSession {
  tokenHash: string;
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  role: 'admin' | 'member';
  createdAt: number;
  expiresAt: number;
}

export interface DbAllowedMember {
  email: string;
  note: string;
  addedBy: string;
  createdAtMs: number;
}

export interface DbLearnerProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  xp: number;
  streakDays: number;
  lastStudyDate: string;
  dailyGoalMinutes: number;
  speechRate: number;
  selectedLevel: LearningLevel;
  completedLessonIds: string[];
  masteredWordIds: string[];
}

export interface DbSavedWord {
  id: string;
  term: string;
  ipa: string;
  meaning: string;
  example: string;
  category: string;
  masteryLevel: number;
  updatedAtMs: number;
}

export interface DbLessonAttempt {
  id: string;
  lessonId: string;
  score: number;
  xpEarned: number;
  completedAtMs: number;
}

export interface DbGroupMembership {
  groupId: string;
  groupName: string;
  joinedAtMs: number;
}

export interface DbStudyGroup {
  groupId: string;
  name: string;
  creatorId: string;
  weeklyGoalXp: number;
}

export interface DbGroupMember {
  uid: string;
  groupId: string;
  displayName: string;
  xp: number;
  streakDays: number;
  completedLessons: number;
  cheers: number;
}

export interface DbFriendship {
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

export interface DbFriendLeaderboardEntry {
  pairId: string;
  uid: string;
  friendCode: string;
  displayName: string;
  level: LearningLevel;
  xp: number;
  streakDays: number;
  completedLessons: number;
}

const VALID_CATEGORIES = new Set([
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
const VALID_LEVELS = new Set<LearningLevel>(['A0', 'A1', 'A2']);
const ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;
const CODE_REGEX = /^[A-Z0-9]{6,12}$/;
const DATE_REGEX = /^(\d{4}-\d{2}-\d{2})?$/;

function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function sanitizeDisplayName(raw: unknown): string {
  const clean = sanitizeText(raw, 100);
  return clean || 'Học viên';
}

function sanitizeCategory(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim() : '';
  return VALID_CATEGORIES.has(s) ? s : 'custom';
}

function sanitizeLevel(raw: unknown): LearningLevel {
  return typeof raw === 'string' && VALID_LEVELS.has(raw as LearningLevel)
    ? (raw as LearningLevel)
    : 'A0';
}

function sanitizeId(raw: unknown, prefix: string): string {
  const s = typeof raw === 'string' ? raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) : '';
  if (s && ID_REGEX.test(s)) return s;
  return `${prefix}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
}

function sanitizeStringList(list: unknown, maxItems: number): string[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    const trimmed = String(item ?? '').trim().slice(0, 64);
    if (trimmed.length >= 1 && !seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
      if (out.length >= maxItems) break;
    }
  }
  return out;
}

function parseJsonStringList(raw: unknown, maxItems: number): string[] {
  if (typeof raw !== 'string') return [];
  try {
    return sanitizeStringList(JSON.parse(raw), maxItems);
  } catch {
    return [];
  }
}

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

function generateGroupCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(6);
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

function deriveFriendCode(uid: string, salt = 0): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const digest = crypto
    .createHash('sha256')
    .update(salt === 0 ? uid : `${uid}#${salt}`)
    .digest();
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += alphabet[digest[i] % alphabet.length];
  }
  return `FR${suffix}`;
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function createDatabase(dbPathInput?: string) {
  const resolvedPath =
    dbPathInput ||
    process.env.SQLITE_DB_PATH ||
    path.resolve(process.cwd(), 'data', 'lingostep.db');

  if (resolvedPath !== ':memory:') {
    fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  }

  const db = new DatabaseSync(resolvedPath);

  if (resolvedPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA synchronous = NORMAL;');
  }
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS allowed_members (
      email TEXT PRIMARY KEY,
      note TEXT NOT NULL DEFAULT '',
      added_by TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      uid TEXT NOT NULL,
      email TEXT NOT NULL,
      display_name TEXT NOT NULL,
      photo_url TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT 'member',
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_email ON sessions(email);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

    CREATE TABLE IF NOT EXISTS users (
      uid TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      photo_url TEXT NOT NULL DEFAULT '',
      xp INTEGER NOT NULL DEFAULT 0,
      streak_days INTEGER NOT NULL DEFAULT 0,
      last_study_date TEXT NOT NULL DEFAULT '',
      daily_goal_minutes INTEGER NOT NULL DEFAULT 10,
      speech_rate REAL NOT NULL DEFAULT 0.9,
      selected_level TEXT NOT NULL DEFAULT 'A0',
      completed_lesson_ids_json TEXT NOT NULL DEFAULT '[]',
      mastered_word_ids_json TEXT NOT NULL DEFAULT '[]',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS saved_words (
      owner_id TEXT NOT NULL,
      id TEXT NOT NULL,
      term TEXT NOT NULL,
      ipa TEXT NOT NULL DEFAULT '',
      meaning TEXT NOT NULL,
      example TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'custom',
      mastery_level INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (owner_id, id)
    );
    CREATE INDEX IF NOT EXISTS idx_saved_words_owner_updated ON saved_words(owner_id, updated_at DESC);

    CREATE TABLE IF NOT EXISTS lesson_attempts (
      owner_id TEXT NOT NULL,
      id TEXT NOT NULL,
      lesson_id TEXT NOT NULL,
      score INTEGER NOT NULL,
      xp_earned INTEGER NOT NULL,
      completed_at INTEGER NOT NULL,
      PRIMARY KEY (owner_id, id)
    );
    CREATE INDEX IF NOT EXISTS idx_attempts_owner_completed ON lesson_attempts(owner_id, completed_at DESC);

    CREATE TABLE IF NOT EXISTS study_groups (
      group_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      creator_id TEXT NOT NULL,
      weekly_goal_xp INTEGER NOT NULL DEFAULT 200,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS group_members (
      group_id TEXT NOT NULL,
      uid TEXT NOT NULL,
      display_name TEXT NOT NULL,
      xp INTEGER NOT NULL DEFAULT 0,
      streak_days INTEGER NOT NULL DEFAULT 0,
      completed_lessons INTEGER NOT NULL DEFAULT 0,
      cheers INTEGER NOT NULL DEFAULT 0,
      joined_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (group_id, uid),
      FOREIGN KEY (group_id) REFERENCES study_groups(group_id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_group_members_uid ON group_members(uid);

    CREATE TABLE IF NOT EXISTS friend_codes (
      friend_code TEXT PRIMARY KEY,
      uid TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      level TEXT NOT NULL DEFAULT 'A0',
      xp INTEGER NOT NULL DEFAULT 0,
      streak_days INTEGER NOT NULL DEFAULT 0,
      completed_lessons INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS friendships (
      pair_id TEXT PRIMARY KEY,
      user_a TEXT NOT NULL,
      user_b TEXT NOT NULL,
      requester_id TEXT NOT NULL,
      recipient_id TEXT NOT NULL,
      requester_name TEXT NOT NULL,
      recipient_name TEXT NOT NULL,
      requester_code TEXT NOT NULL,
      recipient_code TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_friendships_user_a ON friendships(user_a);
    CREATE INDEX IF NOT EXISTS idx_friendships_user_b ON friendships(user_b);
  `);

  // --- Allowlist ---
  const stmtGetAllowed = db.prepare(
    'SELECT email, note, added_by, created_at FROM allowed_members WHERE email = ?'
  );
  const stmtListAllowed = db.prepare(
    'SELECT email, note, added_by, created_at FROM allowed_members ORDER BY created_at DESC, email ASC LIMIT 300'
  );
  const stmtUpsertAllowed = db.prepare(`
    INSERT INTO allowed_members (email, note, added_by, created_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(email) DO UPDATE SET
      note = excluded.note,
      added_by = excluded.added_by
  `);
  const stmtDeleteAllowed = db.prepare('DELETE FROM allowed_members WHERE email = ?');

  // --- Sessions ---
  const stmtInsertSession = db.prepare(`
    INSERT INTO sessions (token_hash, uid, email, display_name, photo_url, role, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const stmtGetSession = db.prepare(
    'SELECT token_hash, uid, email, display_name, photo_url, role, created_at, expires_at FROM sessions WHERE token_hash = ?'
  );
  const stmtDeleteSession = db.prepare('DELETE FROM sessions WHERE token_hash = ?');
  const stmtDeleteSessionsByEmail = db.prepare('DELETE FROM sessions WHERE email = ?');
  const stmtPurgeExpiredSessions = db.prepare('DELETE FROM sessions WHERE expires_at <= ?');

  // --- Users ---
  const stmtGetUserByUid = db.prepare('SELECT * FROM users WHERE uid = ?');
  const stmtInsertUser = db.prepare(`
    INSERT INTO users (
      uid, email, display_name, photo_url, xp, streak_days, last_study_date,
      daily_goal_minutes, speech_rate, selected_level,
      completed_lesson_ids_json, mastered_word_ids_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const stmtUpdateUserIdentity = db.prepare(
    'UPDATE users SET email = ?, display_name = ?, photo_url = ?, updated_at = ? WHERE uid = ?'
  );
  const stmtUpdateUserProgress = db.prepare(`
    UPDATE users
    SET xp = ?, streak_days = ?, last_study_date = ?,
        completed_lesson_ids_json = ?, mastered_word_ids_json = ?, updated_at = ?
    WHERE uid = ?
  `);
  const stmtUpdateUserPrefs = db.prepare(`
    UPDATE users
    SET daily_goal_minutes = ?, speech_rate = ?, selected_level = ?, updated_at = ?
    WHERE uid = ?
  `);

  // --- Saved Words ---
  const stmtListWords = db.prepare(
    'SELECT id, term, ipa, meaning, example, category, mastery_level, updated_at FROM saved_words WHERE owner_id = ? ORDER BY updated_at DESC LIMIT 200'
  );
  const stmtUpsertWord = db.prepare(`
    INSERT INTO saved_words (owner_id, id, term, ipa, meaning, example, category, mastery_level, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(owner_id, id) DO UPDATE SET
      term = excluded.term,
      ipa = excluded.ipa,
      meaning = excluded.meaning,
      example = excluded.example,
      category = excluded.category,
      mastery_level = excluded.mastery_level,
      updated_at = excluded.updated_at
  `);
  const stmtUpdateWord = db.prepare(`
    UPDATE saved_words
    SET term = ?, ipa = ?, meaning = ?, example = ?, category = ?, updated_at = ?
    WHERE owner_id = ? AND id = ?
  `);
  const stmtUpdateWordMastery = db.prepare(
    'UPDATE saved_words SET mastery_level = ?, updated_at = ? WHERE owner_id = ? AND id = ?'
  );
  const stmtDeleteWord = db.prepare(
    'DELETE FROM saved_words WHERE owner_id = ? AND id = ?'
  );

  // --- Lesson Attempts ---
  const stmtListAttempts = db.prepare(
    'SELECT id, lesson_id, score, xp_earned, completed_at FROM lesson_attempts WHERE owner_id = ? ORDER BY completed_at DESC LIMIT 30'
  );
  const stmtInsertAttempt = db.prepare(
    'INSERT INTO lesson_attempts (owner_id, id, lesson_id, score, xp_earned, completed_at) VALUES (?, ?, ?, ?, ?, ?)'
  );

  // --- Study Groups ---
  const stmtGetGroup = db.prepare('SELECT * FROM study_groups WHERE group_id = ?');
  const stmtInsertGroup = db.prepare(
    'INSERT INTO study_groups (group_id, name, creator_id, weekly_goal_xp, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
  );
  const stmtListUserMemberships = db.prepare(`
    SELECT gm.group_id, sg.name AS group_name, gm.joined_at
    FROM group_members gm
    INNER JOIN study_groups sg ON sg.group_id = gm.group_id
    WHERE gm.uid = ?
    ORDER BY gm.joined_at DESC
    LIMIT 20
  `);
  const stmtListGroupMembers = db.prepare(`
    SELECT group_id, uid, display_name, xp, streak_days, completed_lessons, cheers
    FROM group_members
    WHERE group_id = ?
    ORDER BY xp DESC, streak_days DESC
    LIMIT 30
  `);
  const stmtGetGroupMember = db.prepare(
    'SELECT group_id, uid, display_name, xp, streak_days, completed_lessons, cheers FROM group_members WHERE group_id = ? AND uid = ?'
  );
  const stmtUpsertGroupMember = db.prepare(`
    INSERT INTO group_members (group_id, uid, display_name, xp, streak_days, completed_lessons, cheers, joined_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(group_id, uid) DO UPDATE SET
      display_name = excluded.display_name,
      xp = excluded.xp,
      streak_days = excluded.streak_days,
      completed_lessons = excluded.completed_lessons,
      updated_at = excluded.updated_at
  `);
  const stmtSyncUserGroupStats = db.prepare(`
    UPDATE group_members
    SET display_name = ?, xp = ?, streak_days = ?, completed_lessons = ?, updated_at = ?
    WHERE uid = ?
  `);
  const stmtDeleteGroupMember = db.prepare(
    'DELETE FROM group_members WHERE group_id = ? AND uid = ?'
  );
  const stmtCheerGroupMember = db.prepare(
    'UPDATE group_members SET cheers = cheers + 1, updated_at = ? WHERE group_id = ? AND uid = ?'
  );

  // --- Friend Codes & Friendships ---
  const stmtGetFriendCodeByUid = db.prepare('SELECT * FROM friend_codes WHERE uid = ?');
  const stmtGetFriendCodeByCode = db.prepare('SELECT * FROM friend_codes WHERE friend_code = ?');
  const stmtInsertFriendCode = db.prepare(`
    INSERT INTO friend_codes (friend_code, uid, display_name, level, xp, streak_days, completed_lessons, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const stmtUpdateFriendCodeByUid = db.prepare(`
    UPDATE friend_codes
    SET display_name = ?, level = ?, xp = ?, streak_days = ?, completed_lessons = ?, updated_at = ?
    WHERE uid = ?
  `);
  const stmtListFriendshipsByUid = db.prepare(`
    SELECT * FROM friendships
    WHERE user_a = ? OR user_b = ?
    ORDER BY created_at DESC
    LIMIT 50
  `);
  const stmtGetFriendshipByPair = db.prepare('SELECT * FROM friendships WHERE pair_id = ?');
  const stmtInsertFriendship = db.prepare(`
    INSERT INTO friendships (
      pair_id, user_a, user_b, requester_id, recipient_id,
      requester_name, recipient_name, requester_code, recipient_code,
      status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
  `);
  const stmtAcceptFriendship = db.prepare(
    "UPDATE friendships SET status = 'accepted', updated_at = ? WHERE pair_id = ? AND recipient_id = ? AND status = 'pending'"
  );
  const stmtDeleteFriendship = db.prepare(
    'DELETE FROM friendships WHERE pair_id = ? AND (user_a = ? OR user_b = ?)'
  );

  function mapUserRow(row: Record<string, unknown>): DbLearnerProfile {
    return {
      uid: String(row.uid),
      email: String(row.email),
      displayName: sanitizeDisplayName(row.display_name),
      photoURL: String(row.photo_url || ''),
      xp: Number(row.xp || 0),
      streakDays: Number(row.streak_days || 0),
      lastStudyDate: typeof row.last_study_date === 'string' ? row.last_study_date : '',
      dailyGoalMinutes: Math.max(5, Math.min(120, Number(row.daily_goal_minutes || 10))),
      speechRate: Math.max(0.5, Math.min(1.5, Number(row.speech_rate || 0.9))),
      selectedLevel: sanitizeLevel(row.selected_level),
      completedLessonIds: parseJsonStringList(row.completed_lesson_ids_json, 50),
      masteredWordIds: parseJsonStringList(row.mastered_word_ids_json, 200),
    };
  }

  function mapFriendshipRow(row: Record<string, unknown>): DbFriendship {
    return {
      pairId: String(row.pair_id),
      users: [String(row.user_a), String(row.user_b)],
      requesterId: String(row.requester_id),
      recipientId: String(row.recipient_id),
      requesterName: sanitizeDisplayName(row.requester_name),
      recipientName: sanitizeDisplayName(row.recipient_name),
      requesterCode: String(row.requester_code || ''),
      recipientCode: String(row.recipient_code || ''),
      status: row.status === 'accepted' ? 'accepted' : 'pending',
      createdAtMs: Number(row.created_at || 0),
    };
  }

  function ensureFriendCodeForProfile(profile: DbLearnerProfile): string {
    const existing = stmtGetFriendCodeByUid.get(profile.uid) as
      | Record<string, unknown>
      | undefined;
    const now = Date.now();
    if (existing) {
      stmtUpdateFriendCodeByUid.run(
        profile.displayName,
        profile.selectedLevel,
        profile.xp,
        profile.streakDays,
        profile.completedLessonIds.length,
        now,
        profile.uid
      );
      return String(existing.friend_code);
    }

    for (let salt = 0; salt < 12; salt++) {
      const code = deriveFriendCode(profile.uid, salt);
      const taken = stmtGetFriendCodeByCode.get(code);
      if (!taken) {
        stmtInsertFriendCode.run(
          code,
          profile.uid,
          profile.displayName,
          profile.selectedLevel,
          profile.xp,
          profile.streakDays,
          profile.completedLessonIds.length,
          now,
          now
        );
        return code;
      }
    }

    const fallbackCode = `FR${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    stmtInsertFriendCode.run(
      fallbackCode,
      profile.uid,
      profile.displayName,
      profile.selectedLevel,
      profile.xp,
      profile.streakDays,
      profile.completedLessonIds.length,
      now,
      now
    );
    return fallbackCode;
  }

  function syncSocialStats(profile: DbLearnerProfile) {
    const now = Date.now();
    stmtSyncUserGroupStats.run(
      profile.displayName,
      profile.xp,
      profile.streakDays,
      profile.completedLessonIds.length,
      now,
      profile.uid
    );
    ensureFriendCodeForProfile(profile);
  }

  function getOrCreateUserProfile(input: {
    uid: string;
    email: string;
    displayName: string;
    photoURL?: string;
  }): DbLearnerProfile {
    const existing = stmtGetUserByUid.get(input.uid) as
      | Record<string, unknown>
      | undefined;
    const now = Date.now();
    const safeName = sanitizeDisplayName(input.displayName);
    const safeEmail = input.email.trim().toLowerCase();
    const safePhoto = sanitizeText(input.photoURL || '', 500);

    if (existing) {
      if (
        String(existing.email) !== safeEmail ||
        (safePhoto && String(existing.photo_url) !== safePhoto)
      ) {
        stmtUpdateUserIdentity.run(
          safeEmail,
          String(existing.display_name || safeName),
          safePhoto || String(existing.photo_url || ''),
          now,
          input.uid
        );
        const refreshed = stmtGetUserByUid.get(input.uid) as Record<string, unknown>;
        return mapUserRow(refreshed);
      }
      return mapUserRow(existing);
    }

    stmtInsertUser.run(
      input.uid,
      safeEmail,
      safeName,
      safePhoto,
      0,
      0,
      '',
      10,
      0.9,
      'A0',
      '[]',
      '[]',
      now,
      now
    );
    const created = stmtGetUserByUid.get(input.uid) as Record<string, unknown>;
    const profile = mapUserRow(created);
    ensureFriendCodeForProfile(profile);
    return profile;
  }

  function getAcceptedFriends(uid: string, friendships?: DbFriendship[]): DbFriendLeaderboardEntry[] {
    const list = friendships || listFriendships(uid);
    const accepted = list.filter((f) => f.status === 'accepted');
    const out: DbFriendLeaderboardEntry[] = accepted.map((f) => {
      const isRequester = f.requesterId === uid;
      const friendUid = isRequester ? f.recipientId : f.requesterId;
      const friendCode = isRequester ? f.recipientCode : f.requesterCode;
      const fallbackName = isRequester ? f.recipientName : f.requesterName;

      const card = (stmtGetFriendCodeByUid.get(friendUid) ||
        (CODE_REGEX.test(friendCode)
          ? stmtGetFriendCodeByCode.get(friendCode)
          : undefined)) as Record<string, unknown> | undefined;

      if (card) {
        return {
          pairId: f.pairId,
          uid: String(card.uid || friendUid),
          friendCode: String(card.friend_code || friendCode),
          displayName: sanitizeDisplayName(card.display_name || fallbackName),
          level: sanitizeLevel(card.level),
          xp: Number(card.xp || 0),
          streakDays: Number(card.streak_days || 0),
          completedLessons: Number(card.completed_lessons || 0),
        };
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
    });

    return out.sort((a, b) => b.xp - a.xp || b.streakDays - a.streakDays);
  }

  function listFriendships(uid: string): DbFriendship[] {
    const rows = stmtListFriendshipsByUid.all(uid, uid) as Array<Record<string, unknown>>;
    return rows.map(mapFriendshipRow);
  }

  return {
    dbPath: resolvedPath,

    close() {
      db.close();
    },

    getHealthStats() {
      const usersCount = Number(
        (db.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number }).c || 0
      );
      const allowedCount = Number(
        (db.prepare('SELECT COUNT(*) AS c FROM allowed_members').get() as { c: number }).c || 0
      );
      const activeSessionsCount = Number(
        (
          db
            .prepare('SELECT COUNT(*) AS c FROM sessions WHERE expires_at > ?')
            .get(Date.now()) as { c: number }
        ).c || 0
      );
      let fileSizeBytes = 0;
      if (resolvedPath !== ':memory:') {
        try {
          fileSizeBytes = fs.statSync(resolvedPath).size;
        } catch {
          fileSizeBytes = 0;
        }
      }
      return { usersCount, allowedCount, activeSessionsCount, fileSizeBytes };
    },

    // --- Allowlist ---
    isEmailInAllowlist(email: string): boolean {
      const clean = email.trim().toLowerCase();
      if (!clean) return false;
      return Boolean(stmtGetAllowed.get(clean));
    },

    listAllowedMembers(): DbAllowedMember[] {
      const rows = stmtListAllowed.all() as Array<Record<string, unknown>>;
      return rows.map((r) => ({
        email: String(r.email),
        note: String(r.note || ''),
        addedBy: String(r.added_by || ''),
        createdAtMs: Number(r.created_at || 0),
      }));
    },

    addAllowedMember(email: string, note: string, addedBy: string): DbAllowedMember {
      const cleanEmail = email.trim().toLowerCase();
      const safeNote = sanitizeText(note, 80);
      const safeAddedBy = addedBy.trim().toLowerCase().slice(0, 128);
      const now = Date.now();
      stmtUpsertAllowed.run(cleanEmail, safeNote, safeAddedBy, now);
      return {
        email: cleanEmail,
        note: safeNote,
        addedBy: safeAddedBy,
        createdAtMs: now,
      };
    },

    removeAllowedMember(email: string): void {
      const cleanEmail = email.trim().toLowerCase();
      stmtDeleteAllowed.run(cleanEmail);
      // Immediately revoke active sessions for this revoked email
      stmtDeleteSessionsByEmail.run(cleanEmail);
    },

    // --- Sessions ---
    createSession(input: {
      uid: string;
      email: string;
      displayName: string;
      photoURL: string;
      role: 'admin' | 'member';
      ttlMs: number;
    }): { rawToken: string; session: DbSession } {
      const rawToken = crypto.randomBytes(32).toString('base64url');
      const tokenHash = hashSessionToken(rawToken);
      const now = Date.now();
      const expiresAt = now + input.ttlMs;
      const cleanEmail = input.email.trim().toLowerCase();
      const safeName = sanitizeDisplayName(input.displayName);
      const safePhoto = sanitizeText(input.photoURL, 500);

      stmtPurgeExpiredSessions.run(now);
      stmtInsertSession.run(
        tokenHash,
        input.uid,
        cleanEmail,
        safeName,
        safePhoto,
        input.role,
        now,
        expiresAt
      );

      return {
        rawToken,
        session: {
          tokenHash,
          uid: input.uid,
          email: cleanEmail,
          displayName: safeName,
          photoURL: safePhoto,
          role: input.role,
          createdAt: now,
          expiresAt,
        },
      };
    },

    getSessionByRawToken(rawToken: string): DbSession | null {
      if (!rawToken || rawToken.length < 16) return null;
      const tokenHash = hashSessionToken(rawToken);
      const row = stmtGetSession.get(tokenHash) as Record<string, unknown> | undefined;
      if (!row) return null;
      const expiresAt = Number(row.expires_at || 0);
      if (expiresAt <= Date.now()) {
        stmtDeleteSession.run(tokenHash);
        return null;
      }
      return {
        tokenHash: String(row.token_hash),
        uid: String(row.uid),
        email: String(row.email),
        displayName: String(row.display_name),
        photoURL: String(row.photo_url || ''),
        role: row.role === 'admin' ? 'admin' : 'member',
        createdAt: Number(row.created_at || 0),
        expiresAt,
      };
    },

    deleteSessionByRawToken(rawToken: string): void {
      if (!rawToken) return;
      stmtDeleteSession.run(hashSessionToken(rawToken));
    },

    deleteSessionsByEmail(email: string): void {
      stmtDeleteSessionsByEmail.run(email.trim().toLowerCase());
    },

    // --- Profile & Full User State ---
    getOrCreateUserProfile,

    getFullLearnerState(identity: {
      uid: string;
      email: string;
      displayName: string;
      photoURL?: string;
    }) {
      const profile = getOrCreateUserProfile(identity);
      const myFriendCode = ensureFriendCodeForProfile(profile);
      const savedWords = (
        stmtListWords.all(profile.uid) as Array<Record<string, unknown>>
      ).map((r): DbSavedWord => ({
        id: String(r.id),
        term: String(r.term),
        ipa: String(r.ipa || ''),
        meaning: String(r.meaning),
        example: String(r.example || ''),
        category: sanitizeCategory(r.category),
        masteryLevel: Math.max(0, Math.min(3, Number(r.mastery_level || 0))),
        updatedAtMs: Number(r.updated_at || 0),
      }));
      const attempts = (
        stmtListAttempts.all(profile.uid) as Array<Record<string, unknown>>
      ).map((r): DbLessonAttempt => ({
        id: String(r.id),
        lessonId: String(r.lesson_id),
        score: Number(r.score || 0),
        xpEarned: Number(r.xp_earned || 0),
        completedAtMs: Number(r.completed_at || 0),
      }));
      const memberships = (
        stmtListUserMemberships.all(profile.uid) as Array<Record<string, unknown>>
      ).map((r): DbGroupMembership => ({
        groupId: String(r.group_id),
        groupName: String(r.group_name || 'Nhóm học'),
        joinedAtMs: Number(r.joined_at || 0),
      }));
      const friendships = listFriendships(profile.uid);
      const acceptedFriends = getAcceptedFriends(profile.uid, friendships);

      return {
        profile,
        savedWords,
        attempts,
        memberships,
        myFriendCode,
        friendships,
        acceptedFriends,
      };
    },

    updateUserPreferences(
      uid: string,
      input: {
        dailyGoalMinutes?: number;
        speechRate?: number;
        selectedLevel?: string;
      }
    ): DbLearnerProfile | null {
      const row = stmtGetUserByUid.get(uid) as Record<string, unknown> | undefined;
      if (!row) return null;
      const cur = mapUserRow(row);
      const nextDailyGoal =
        typeof input.dailyGoalMinutes === 'number' && Number.isFinite(input.dailyGoalMinutes)
          ? Math.max(5, Math.min(120, Math.round(input.dailyGoalMinutes)))
          : cur.dailyGoalMinutes;
      const nextSpeechRate =
        typeof input.speechRate === 'number' && Number.isFinite(input.speechRate)
          ? Math.max(0.5, Math.min(1.5, Number(input.speechRate.toFixed(2))))
          : cur.speechRate;
      const nextLevel =
        input.selectedLevel !== undefined
          ? sanitizeLevel(input.selectedLevel)
          : cur.selectedLevel;

      stmtUpdateUserPrefs.run(nextDailyGoal, nextSpeechRate, nextLevel, Date.now(), uid);
      const updated = mapUserRow(stmtGetUserByUid.get(uid) as Record<string, unknown>);
      if (nextLevel !== cur.selectedLevel) {
        ensureFriendCodeForProfile(updated);
      }
      return updated;
    },

    completeLesson(
      uid: string,
      input: { lessonId: string; score: number; xpEarned: number }
    ): { profile: DbLearnerProfile; attempt: DbLessonAttempt } | null {
      const row = stmtGetUserByUid.get(uid) as Record<string, unknown> | undefined;
      if (!row) return null;
      const cur = mapUserRow(row);

      const safeLessonId = sanitizeId(input.lessonId, 'lesson');
      const safeScore = Math.max(0, Math.min(100, Math.round(Number(input.score) || 0)));
      const safeXpEarned = Math.max(0, Math.min(500, Math.round(Number(input.xpEarned) || 0)));

      const nextCompleted = sanitizeStringList(
        [...cur.completedLessonIds, safeLessonId],
        50
      );
      const streak = computeUpdatedStreak(cur.streakDays, cur.lastStudyDate);
      const nextXp = Math.min(1_000_000, cur.xp + safeXpEarned);
      const now = Date.now();

      const attemptId = sanitizeId(
        `att_${now}_${crypto.randomBytes(3).toString('hex')}`,
        'att'
      );

      stmtUpdateUserProgress.run(
        nextXp,
        streak.streakDays,
        DATE_REGEX.test(streak.lastStudyDate) ? streak.lastStudyDate : '',
        JSON.stringify(nextCompleted),
        JSON.stringify(cur.masteredWordIds),
        now,
        uid
      );
      stmtInsertAttempt.run(uid, attemptId, safeLessonId, safeScore, safeXpEarned, now);

      const updated = mapUserRow(stmtGetUserByUid.get(uid) as Record<string, unknown>);
      syncSocialStats(updated);

      return {
        profile: updated,
        attempt: {
          id: attemptId,
          lessonId: safeLessonId,
          score: safeScore,
          xpEarned: safeXpEarned,
          completedAtMs: now,
        },
      };
    },

    awardPracticeXp(
      uid: string,
      input: { xpGain: number; activityKey?: string }
    ): DbLearnerProfile | null {
      const row = stmtGetUserByUid.get(uid) as Record<string, unknown> | undefined;
      if (!row) return null;
      const cur = mapUserRow(row);

      const safeGain = Math.max(0, Math.min(200, Math.round(Number(input.xpGain) || 0)));
      const nextMastered = input.activityKey
        ? sanitizeStringList(
            [...cur.masteredWordIds, sanitizeId(input.activityKey, 'act')],
            200
          )
        : cur.masteredWordIds;
      const streak = computeUpdatedStreak(cur.streakDays, cur.lastStudyDate);
      const nextXp = Math.min(1_000_000, cur.xp + safeGain);

      stmtUpdateUserProgress.run(
        nextXp,
        streak.streakDays,
        streak.lastStudyDate,
        JSON.stringify(cur.completedLessonIds),
        JSON.stringify(nextMastered),
        Date.now(),
        uid
      );
      const updated = mapUserRow(stmtGetUserByUid.get(uid) as Record<string, unknown>);
      syncSocialStats(updated);
      return updated;
    },

    markWordMastered(
      uid: string,
      input: { wordId: string; awardXp?: boolean }
    ): DbLearnerProfile | null {
      const row = stmtGetUserByUid.get(uid) as Record<string, unknown> | undefined;
      if (!row) return null;
      const cur = mapUserRow(row);

      const safeWordId = sanitizeId(input.wordId, 'w');
      const alreadyMastered = cur.masteredWordIds.includes(safeWordId);
      const nextMastered = sanitizeStringList(
        [...cur.masteredWordIds, safeWordId],
        200
      );
      const awardXp = input.awardXp !== false;
      const xpGain = awardXp && !alreadyMastered ? 5 : 0;
      const streak = computeUpdatedStreak(cur.streakDays, cur.lastStudyDate);
      const nextXp = Math.min(1_000_000, cur.xp + xpGain);

      if (alreadyMastered && cur.lastStudyDate === streak.lastStudyDate) {
        return cur;
      }

      stmtUpdateUserProgress.run(
        nextXp,
        streak.streakDays,
        streak.lastStudyDate,
        JSON.stringify(cur.completedLessonIds),
        JSON.stringify(nextMastered),
        Date.now(),
        uid
      );
      const updated = mapUserRow(stmtGetUserByUid.get(uid) as Record<string, unknown>);
      if (xpGain > 0) {
        syncSocialStats(updated);
      }
      return updated;
    },

    // --- Saved Words ---
    upsertSavedWord(
      uid: string,
      input: {
        id?: string;
        term: string;
        ipa?: string;
        meaning: string;
        example?: string;
        category?: string;
        masteryLevel?: number;
      }
    ): DbSavedWord | null {
      const term = sanitizeText(input.term, 80);
      const meaning = sanitizeText(input.meaning, 160);
      if (!term || !meaning) return null;

      const id = sanitizeId(
        input.id || `custom_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        'word'
      );
      const ipa = sanitizeText(input.ipa || '', 80);
      const example = sanitizeText(input.example || '', 240);
      const category = sanitizeCategory(input.category);
      const masteryLevel = Math.max(
        0,
        Math.min(3, Math.round(Number(input.masteryLevel ?? 0)))
      );
      const now = Date.now();

      stmtUpsertWord.run(
        uid,
        id,
        term,
        ipa,
        meaning,
        example,
        category,
        masteryLevel,
        now,
        now
      );

      return {
        id,
        term,
        ipa,
        meaning,
        example,
        category,
        masteryLevel,
        updatedAtMs: now,
      };
    },

    updateSavedWord(
      uid: string,
      wordId: string,
      input: {
        term: string;
        ipa?: string;
        meaning: string;
        example?: string;
        category?: string;
      }
    ): boolean {
      const term = sanitizeText(input.term, 80);
      const meaning = sanitizeText(input.meaning, 160);
      if (!term || !meaning) return false;
      const res = stmtUpdateWord.run(
        term,
        sanitizeText(input.ipa || '', 80),
        meaning,
        sanitizeText(input.example || '', 240),
        sanitizeCategory(input.category),
        Date.now(),
        uid,
        wordId
      );
      return Number(res.changes || 0) > 0;
    },

    updateSavedWordMastery(uid: string, wordId: string, masteryLevel: number): boolean {
      const safeLevel = Math.max(0, Math.min(3, Math.round(masteryLevel)));
      const res = stmtUpdateWordMastery.run(safeLevel, Date.now(), uid, wordId);
      return Number(res.changes || 0) > 0;
    },

    deleteSavedWord(uid: string, wordId: string): boolean {
      const res = stmtDeleteWord.run(uid, wordId);
      return Number(res.changes || 0) > 0;
    },

    // --- Study Groups ---
    createStudyGroup(
      uid: string,
      input: { name: string; weeklyGoalXp?: number }
    ): { ok: true; group: DbStudyGroup; membership: DbGroupMembership } | { ok: false; error: string } {
      const name = sanitizeText(input.name, 60);
      if (name.length < 2) {
        return { ok: false, error: 'Tên nhóm cần tối thiểu 2 ký tự.' };
      }
      const weeklyGoalXp = Math.max(
        50,
        Math.min(5000, Math.round(Number(input.weeklyGoalXp) || 200))
      );

      const userRow = stmtGetUserByUid.get(uid) as Record<string, unknown> | undefined;
      if (!userRow) return { ok: false, error: 'Không tìm thấy hồ sơ học viên.' };
      const profile = mapUserRow(userRow);

      let groupId = '';
      for (let i = 0; i < 8; i++) {
        const candidate = generateGroupCode();
        if (!stmtGetGroup.get(candidate)) {
          groupId = candidate;
          break;
        }
      }
      if (!groupId) {
        return { ok: false, error: 'Không thể tạo mã nhóm lúc này.' };
      }

      const now = Date.now();
      stmtInsertGroup.run(groupId, name, uid, weeklyGoalXp, now, now);
      stmtUpsertGroupMember.run(
        groupId,
        uid,
        profile.displayName,
        profile.xp,
        profile.streakDays,
        profile.completedLessonIds.length,
        0,
        now,
        now
      );

      return {
        ok: true,
        group: { groupId, name, creatorId: uid, weeklyGoalXp },
        membership: { groupId, groupName: name, joinedAtMs: now },
      };
    },

    joinStudyGroup(
      uid: string,
      rawCode: string
    ): { ok: true; group: DbStudyGroup; membership: DbGroupMembership } | { ok: false; error: string } {
      const code = String(rawCode || '').trim().toUpperCase();
      if (!CODE_REGEX.test(code)) {
        return { ok: false, error: 'Mã nhóm gồm 6–12 ký tự chữ hoa và số.' };
      }

      const groupRow = stmtGetGroup.get(code) as Record<string, unknown> | undefined;
      if (!groupRow) {
        return { ok: false, error: 'Không tìm thấy nhóm với mã này.' };
      }

      const userRow = stmtGetUserByUid.get(uid) as Record<string, unknown> | undefined;
      if (!userRow) return { ok: false, error: 'Không tìm thấy hồ sơ học viên.' };
      const profile = mapUserRow(userRow);

      const now = Date.now();
      const existingMember = stmtGetGroupMember.get(code, uid) as
        | Record<string, unknown>
        | undefined;
      stmtUpsertGroupMember.run(
        code,
        uid,
        profile.displayName,
        profile.xp,
        profile.streakDays,
        profile.completedLessonIds.length,
        existingMember ? Number(existingMember.cheers || 0) : 0,
        now,
        now
      );

      const group: DbStudyGroup = {
        groupId: String(groupRow.group_id),
        name: String(groupRow.name),
        creatorId: String(groupRow.creator_id),
        weeklyGoalXp: Number(groupRow.weekly_goal_xp || 200),
      };

      return {
        ok: true,
        group,
        membership: { groupId: group.groupId, groupName: group.name, joinedAtMs: now },
      };
    },

    getGroupDetails(
      uid: string,
      groupId: string
    ): { group: DbStudyGroup; members: DbGroupMember[] } | null {
      const code = String(groupId || '').trim().toUpperCase();
      if (!CODE_REGEX.test(code)) return null;
      // Only members of the group can view group leaderboard
      const membership = stmtGetGroupMember.get(code, uid);
      if (!membership) return null;

      const groupRow = stmtGetGroup.get(code) as Record<string, unknown> | undefined;
      if (!groupRow) return null;

      const members = (
        stmtListGroupMembers.all(code) as Array<Record<string, unknown>>
      ).map((r): DbGroupMember => ({
        uid: String(r.uid),
        groupId: String(r.group_id),
        displayName: sanitizeDisplayName(r.display_name),
        xp: Number(r.xp || 0),
        streakDays: Number(r.streak_days || 0),
        completedLessons: Number(r.completed_lessons || 0),
        cheers: Number(r.cheers || 0),
      }));

      return {
        group: {
          groupId: String(groupRow.group_id),
          name: String(groupRow.name),
          creatorId: String(groupRow.creator_id),
          weeklyGoalXp: Number(groupRow.weekly_goal_xp || 200),
        },
        members,
      };
    },

    leaveStudyGroup(uid: string, groupId: string): void {
      const code = String(groupId || '').trim().toUpperCase();
      stmtDeleteGroupMember.run(code, uid);
    },

    cheerGroupMember(
      actorUid: string,
      groupId: string,
      targetUid: string
    ): boolean {
      const code = String(groupId || '').trim().toUpperCase();
      if (actorUid === targetUid) return false;
      // Actor must belong to the same group
      if (!stmtGetGroupMember.get(code, actorUid)) return false;
      const res = stmtCheerGroupMember.run(Date.now(), code, targetUid);
      return Number(res.changes || 0) > 0;
    },

    // --- Friends ---
    sendFriendRequest(
      uid: string,
      rawCode: string
    ): { ok: true; message: string; friendships: DbFriendship[]; acceptedFriends: DbFriendLeaderboardEntry[] } | { ok: false; error: string } {
      const targetCode = String(rawCode || '').trim().toUpperCase();
      if (!CODE_REGEX.test(targetCode)) {
        return { ok: false, error: 'Mã kết bạn không hợp lệ (ví dụ: FR8K2P9Q).' };
      }

      const userRow = stmtGetUserByUid.get(uid) as Record<string, unknown> | undefined;
      if (!userRow) return { ok: false, error: 'Không tìm thấy hồ sơ của bạn.' };
      const myProfile = mapUserRow(userRow);
      const myCode = ensureFriendCodeForProfile(myProfile);

      if (targetCode === myCode) {
        return { ok: false, error: 'Đây là mã kết bạn của chính bạn.' };
      }

      const targetCard = stmtGetFriendCodeByCode.get(targetCode) as
        | Record<string, unknown>
        | undefined;
      if (!targetCard) {
        return { ok: false, error: 'Không tìm thấy học viên với mã kết bạn này.' };
      }

      const targetUid = String(targetCard.uid);
      if (targetUid === uid) {
        return { ok: false, error: 'Đây là mã kết bạn của chính bạn.' };
      }

      const [userA, userB] = uid < targetUid ? [uid, targetUid] : [targetUid, uid];
      const pairId = `${userA}_${userB}`;
      const existing = stmtGetFriendshipByPair.get(pairId) as
        | Record<string, unknown>
        | undefined;
      const now = Date.now();

      if (existing) {
        if (existing.status === 'accepted') {
          return { ok: false, error: 'Hai bạn đã là bạn bè rồi.' };
        }
        if (String(existing.requester_id) === uid) {
          return { ok: false, error: 'Bạn đã gửi lời mời kết bạn trước đó rồi.' };
        }
        // Mutual request -> auto accept!
        stmtAcceptFriendship.run(now, pairId, uid);
        const friendships = listFriendships(uid);
        return {
          ok: true,
          message: `Đã kết bạn thành công với ${sanitizeDisplayName(targetCard.display_name)}!`,
          friendships,
          acceptedFriends: getAcceptedFriends(uid, friendships),
        };
      }

      stmtInsertFriendship.run(
        pairId,
        userA,
        userB,
        uid,
        targetUid,
        myProfile.displayName,
        sanitizeDisplayName(targetCard.display_name),
        myCode,
        targetCode,
        now,
        now
      );

      const friendships = listFriendships(uid);
      return {
        ok: true,
        message: `Đã gửi lời mời kết bạn tới ${sanitizeDisplayName(targetCard.display_name)}.`,
        friendships,
        acceptedFriends: getAcceptedFriends(uid, friendships),
      };
    },

    acceptFriendRequest(
      uid: string,
      pairId: string
    ): { friendships: DbFriendship[]; acceptedFriends: DbFriendLeaderboardEntry[] } {
      stmtAcceptFriendship.run(Date.now(), pairId, uid);
      const friendships = listFriendships(uid);
      return {
        friendships,
        acceptedFriends: getAcceptedFriends(uid, friendships),
      };
    },

    removeFriendship(
      uid: string,
      pairId: string
    ): { friendships: DbFriendship[]; acceptedFriends: DbFriendLeaderboardEntry[] } {
      stmtDeleteFriendship.run(pairId, uid, uid);
      const friendships = listFriendships(uid);
      return {
        friendships,
        acceptedFriends: getAcceptedFriends(uid, friendships),
      };
    },

    getFriendStats(uid: string): {
      friendships: DbFriendship[];
      acceptedFriends: DbFriendLeaderboardEntry[];
    } {
      const friendships = listFriendships(uid);
      return {
        friendships,
        acceptedFriends: getAcceptedFriends(uid, friendships),
      };
    },
  };
}

export type AppDatabase = ReturnType<typeof createDatabase>;
