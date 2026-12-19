import { ArrowRight, Check, Flame, Play, Star, Users } from 'lucide-react';
import {
  LESSONS,
  LEVEL_INFO,
  UNITS,
  type LearningLevel,
  type Lesson,
} from '../data/curriculum';
import { useLearning } from '../context/LearningContext';
import type { NavSection } from './TopBar';

interface RoadmapViewProps {
  onStartLesson: (lesson: Lesson) => void;
  onNavigate: (section: NavSection) => void;
}

const CHAPTER_ACCENTS = [
  'bg-emerald-600',
  'bg-sky-600',
  'bg-amber-600',
  'bg-teal-600',
  'bg-indigo-600',
  'bg-rose-600',
];

const NODE_OFFSETS = ['translate-x-0', 'sm:-translate-x-10', 'sm:translate-x-10'];

const NEXT_LEVEL_MAP: Record<LearningLevel, LearningLevel | null> = {
  A0: 'A1',
  A1: 'A2',
  A2: null,
};

export function RoadmapView({ onStartLesson, onNavigate }: RoadmapViewProps) {
  const {
    authError,
    profile,
    selectedLevel,
    setSelectedLevel,
    memberships,
    acceptedFriends,
    incomingRequests,
  } = useLearning();

  const levelUnits = UNITS.filter((u) => u.level === selectedLevel);
  const levelLessons = LESSONS.filter((l) => l.level === selectedLevel);
  const nextLessonInLevel =
    levelLessons.find((l) => !profile.completedLessonIds.includes(l.id)) ||
    levelLessons[0] ||
    LESSONS[0];

  const levelCompletedCount = levelLessons.filter((l) =>
    profile.completedLessonIds.includes(l.id)
  ).length;
  const isLevelFinished =
    levelLessons.length > 0 && levelCompletedCount === levelLessons.length;
  const nextLevel = NEXT_LEVEL_MAP[selectedLevel];
  const activeLevelInfo =
    LEVEL_INFO.find((lv) => lv.id === selectedLevel) || LEVEL_INFO[0];

  const socialSummary =
    incomingRequests.length > 0
      ? `Có ${incomingRequests.length} lời mời kết bạn đang chờ — Mở ngay`
      : acceptedFriends.length > 0 || memberships.length > 0
      ? `${acceptedFriends.length} bạn bè · ${memberships.length} nhóm thi đua — Xem bảng xếp hạng`
      : 'Kết bạn (Add Fr) & lập nhóm thi đua điểm XP mỗi tuần';

  return (
    <div className="max-w-[780px] mx-auto px-5 sm:px-8 py-6 sm:py-8 space-y-6">
      {authError && (
        <div
          role="alert"
          className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl px-4 py-3 text-sm"
        >
          {authError}
        </div>
      )}

      {/* Compact Duolingo-style Top Stats Bar */}
      <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-6 flex-wrap">
          <div className="flex items-center gap-2">
            <Flame className="w-5 h-5 text-amber-500 shrink-0" />
            <div>
              <p className="text-lg font-extrabold text-slate-900 font-mono tabular-nums leading-none">
                {profile.streakDays}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">Chuỗi ngày</p>
            </div>
          </div>

          <div className="h-7 w-px bg-slate-200" aria-hidden="true" />

          <div className="flex items-center gap-2">
            <Star className="w-5 h-5 text-emerald-600 shrink-0" />
            <div>
              <p className="text-lg font-extrabold text-slate-900 font-mono tabular-nums leading-none">
                {profile.xp} XP
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">Điểm tích lũy</p>
            </div>
          </div>

          <div className="h-7 w-px bg-slate-200" aria-hidden="true" />

          <div>
            <p className="text-lg font-extrabold text-slate-900 font-mono tabular-nums leading-none">
              {profile.completedLessonIds.length}/{LESSONS.length}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">Tổng bài xong</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onStartLesson(nextLessonInLevel)}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl border-b-4 border-emerald-800 active:border-b-0 active:translate-y-0.5 transition-all whitespace-nowrap shrink-0"
        >
          <Play className="w-4 h-4 fill-current" />
          Học tiếp {selectedLevel}
        </button>
      </section>

      {/* 3-Level Selector: A0 / A1 / A2 */}
      <section aria-label="Chọn trình độ học" className="space-y-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {LEVEL_INFO.map((lv) => {
            const isSelected = selectedLevel === lv.id;
            const lvLessons = LESSONS.filter((l) => l.level === lv.id);
            const lvDone = lvLessons.filter((l) =>
              profile.completedLessonIds.includes(l.id)
            ).length;
            const lvComplete = lvLessons.length > 0 && lvDone === lvLessons.length;

            return (
              <button
                key={lv.id}
                type="button"
                onClick={() => setSelectedLevel(lv.id)}
                className={`text-left p-4 rounded-2xl border-2 transition-colors ${
                  isSelected
                    ? 'bg-emerald-50 border-emerald-600 text-slate-900'
                    : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-xs font-bold ${
                      isSelected ? 'text-emerald-700' : 'text-slate-500'
                    }`}
                  >
                    {lv.badge}
                  </span>
                  <span className="text-xs font-mono tabular-nums font-bold text-slate-600">
                    {lvComplete ? '✓ Xong' : `${lvDone}/${lvLessons.length} bài`}
                  </span>
                </div>
                <p className="text-base font-extrabold text-slate-900 mt-1">
                  {lv.name}
                </p>
                <p className="text-xs text-slate-500 mt-0.5 line-clamp-1">
                  {lv.tagline}
                </p>
              </button>
            );
          })}
        </div>
        <p className="text-xs text-slate-500 px-1">
          Đang học <strong className="text-slate-800">{activeLevelInfo.badge} ({activeLevelInfo.name})</strong> — {activeLevelInfo.tagline}.
        </p>
      </section>

      {/* Quick Friends & Competition Banner */}
      <button
        type="button"
        onClick={() => onNavigate('groups')}
        className="w-full text-left bg-sky-50/80 hover:bg-sky-100/70 border border-sky-200 rounded-2xl px-5 py-3.5 flex items-center justify-between gap-4 transition-colors"
      >
        <div className="flex items-center gap-3 min-w-0">
          <Users className="w-5 h-5 text-sky-700 shrink-0" />
          <p className="text-sm font-semibold text-slate-900 truncate">
            {socialSummary}
          </p>
        </div>
        <span className="text-xs font-bold text-sky-700 whitespace-nowrap shrink-0">
          Mở Bạn bè →
        </span>
      </button>

      {/* Duolingo-Style Winding Lesson Path for Active Level */}
      <div className="space-y-10 pt-2">
        {levelUnits.map((unit, unitIdx) => {
          const unitLessons = LESSONS.filter((l) => l.unitId === unit.id);
          const headerColor =
            CHAPTER_ACCENTS[(Number(unit.number) - 1) % CHAPTER_ACCENTS.length];
          const unitDone = unitLessons.filter((l) =>
            profile.completedLessonIds.includes(l.id)
          ).length;

          return (
            <section key={unit.id} className="space-y-6">
              {/* Crisp Chapter Banner */}
              <div
                className={`${headerColor} text-white rounded-2xl px-6 py-4 flex items-center justify-between gap-4`}
              >
                <div>
                  <p className="text-xs text-white/80 font-medium">
                    Chương {unit.number} · Trình độ {unit.level}
                  </p>
                  <h2 className="text-lg sm:text-xl font-extrabold mt-0.5">
                    {unit.title}
                  </h2>
                </div>
                <span className="text-sm font-mono tabular-nums font-semibold text-white/95 shrink-0">
                  {unitDone}/{unitLessons.length}
                </span>
              </div>

              {/* Stepped Circular Lesson Nodes */}
              <div className="flex flex-col items-center gap-6 py-2">
                {unitLessons.map((lesson, idx) => {
                  const isDone = profile.completedLessonIds.includes(lesson.id);
                  const isCurrent = lesson.id === nextLessonInLevel.id;
                  const offsetClass =
                    NODE_OFFSETS[(unitIdx + idx) % NODE_OFFSETS.length];

                  return (
                    <div
                      key={lesson.id}
                      className={`flex flex-col items-center text-center transition-transform ${offsetClass}`}
                    >
                      <button
                        type="button"
                        onClick={() => onStartLesson(lesson)}
                        className={`relative w-20 h-20 rounded-full flex items-center justify-center transition-transform hover:scale-105 active:scale-95 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-200 ${
                          isDone
                            ? 'bg-emerald-600 text-white border-b-4 border-emerald-800'
                            : isCurrent
                            ? 'bg-sky-600 text-white border-b-4 border-sky-800 ring-4 ring-sky-200'
                            : 'bg-white text-slate-700 border-2 border-slate-300 border-b-4 hover:border-sky-400'
                        }`}
                      >
                        {isDone ? (
                          <Check className="w-8 h-8 stroke-[3]" />
                        ) : (
                          <Play
                            className={`w-7 h-7 ${
                              isCurrent
                                ? 'fill-white text-white ml-0.5'
                                : 'text-slate-500 ml-0.5'
                            }`}
                          />
                        )}
                      </button>

                      <div className="mt-2.5 max-w-[220px]">
                        <p className="text-sm font-bold text-slate-900">
                          {lesson.title}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {lesson.orderLabel} · {lesson.vocabIds.length} từ · +
                          {lesson.xpReward} XP
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}

        {/* Level Completion Next-Step Prompt */}
        {isLevelFinished && nextLevel && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-base font-extrabold text-emerald-950">
                Bạn đã hoàn thành toàn bộ Level {selectedLevel}!
              </p>
              <p className="text-sm text-emerald-800 mt-0.5">
                Sẵn sàng chuyển lên Level {nextLevel} để mở thêm bài học giao tiếp mới.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedLevel(nextLevel)}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl border-b-4 border-emerald-800 whitespace-nowrap"
            >
              Lên Level {nextLevel}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
