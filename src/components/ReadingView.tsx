import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Loader2,
  Mic,
  Play,
  Square,
  Volume2,
} from 'lucide-react';
import { LEVEL_INFO, type LearningLevel } from '../data/curriculum';
import {
  MINI_STORIES,
  SPEAKING_SENTENCES,
  type MiniStory,
} from '../data/practiceData';
import { useLearning } from '../context/LearningContext';
import { usePronunciationRecorder } from '../hooks/usePronunciationRecorder';
import { getPronunciationGrade } from '../lib/pronunciation';
import {
  getSpeechState,
  prefetchEnglish,
  speakEnglish,
  stopSpeech,
  subscribeSpeechState,
  type SpeechState,
} from '../lib/speech';

type ReadingTab = 'aloud' | 'stories';

export function ReadingView() {
  const { profile, selectedLevel, setSelectedLevel, awardPracticeXp } =
    useLearning();
  const [tab, setTab] = useState<ReadingTab>('aloud');

  const levelSentences = useMemo(
    () => SPEAKING_SENTENCES.filter((s) => s.level === selectedLevel),
    [selectedLevel]
  );
  const levelStories = useMemo(
    () => MINI_STORIES.filter((s) => s.level === selectedLevel),
    [selectedLevel]
  );

  // Mode 1: Read Aloud & Pronunciation Scoring
  const [sentenceIdx, setSentenceIdx] = useState(0);
  const [earnedXpBanner, setEarnedXpBanner] = useState<string | null>(null);

  // Mode 2: Mini Stories
  const [selectedStory, setSelectedStory] = useState<MiniStory>(
    () => levelStories[0] || MINI_STORIES[0]
  );
  const [showTranslations, setShowTranslations] = useState(true);
  const [storyAnswers, setStoryAnswers] = useState<Record<number, string>>({});
  const [storyCompleted, setStoryCompleted] = useState(false);
  const [speechState, setSpeechState] = useState<SpeechState>(() =>
    getSpeechState()
  );

  useEffect(() => {
    const unsubscribe = subscribeSpeechState(setSpeechState);
    return () => {
      unsubscribe();
      stopSpeech();
    };
  }, []);

  const safeSentenceIdx =
    sentenceIdx < levelSentences.length ? sentenceIdx : 0;
  const currentSentence =
    levelSentences[safeSentenceIdx] || SPEAKING_SENTENCES[0];

  const recorder = usePronunciationRecorder({
    targetText: currentSentence.english,
    maxDurationMs: 10000,
    onScored: (scored) => {
      if (scored.score >= 70) {
        awardPracticeXp(10, currentSentence.id);
        setEarnedXpBanner(
          `Đạt ${scored.score}/100 điểm phát âm! +10 XP đã được cộng.`
        );
      } else {
        setEarnedXpBanner(null);
      }
    },
  });

  const { reset: resetRecorder } = recorder;

  // Sync active sentence & story cleanly whenever selectedLevel changes
  useEffect(() => {
    resetRecorder();
    setSentenceIdx(0);
    setEarnedXpBanner(null);

    const firstStory =
      MINI_STORIES.find((s) => s.level === selectedLevel) || MINI_STORIES[0];
    setSelectedStory(firstStory);
    setStoryAnswers({});
    setStoryCompleted(false);
  }, [selectedLevel, resetRecorder]);

  useEffect(() => {
    if (tab === 'aloud' && currentSentence?.english) {
      prefetchEnglish(currentSentence.english);
    }
  }, [tab, currentSentence?.english]);

  const handleChangeLevel = (lv: LearningLevel) => {
    setSelectedLevel(lv);
  };

  const handleChangeSentence = (nextIdx: number) => {
    resetRecorder();
    setSentenceIdx(nextIdx);
    setEarnedXpBanner(null);
  };

  const handleManualCompleteSentence = async () => {
    await awardPracticeXp(10, currentSentence.id);
    setEarnedXpBanner('Tuyệt vời! +10 XP cho câu luyện đọc này.');
  };

  const handleSelectStory = (story: MiniStory) => {
    setSelectedStory(story);
    setStoryAnswers({});
    setStoryCompleted(false);
  };

  const handleSelectStoryAnswer = async (qIdx: number, opt: string) => {
    const next = { ...storyAnswers, [qIdx]: opt };
    setStoryAnswers(next);

    const allAnswered = selectedStory.questions.every((_, idx) => next[idx]);
    const allRight = selectedStory.questions.every(
      (q, idx) => next[idx] === q.answer
    );
    if (allAnswered && allRight && !storyCompleted) {
      setStoryCompleted(true);
      await awardPracticeXp(selectedStory.xpReward, selectedStory.id);
    }
  };

  const isSentencePracticed = profile.masteredWordIds.includes(
    currentSentence.id
  );
  const scoredResult = recorder.result;
  const grade = scoredResult ? getPronunciationGrade(scoredResult.score) : null;
  const wordTips = scoredResult
    ? scoredResult.words.filter(
        (w) => w.status !== 'correct' && w.noteVi && w.noteVi.trim().length > 0
      )
    : [];

  return (
    <div className="max-w-[820px] mx-auto px-5 sm:px-8 py-6 sm:py-8 space-y-6">
      {/* Header + 2-Tab Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900">
            Luyện đọc & Chấm phát âm
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Nghe giọng Mỹ chuẩn, thu âm đọc lại để chấm điểm từng từ hoặc đọc
            truyện hội thoại theo trình độ.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Chế độ luyện đọc"
          className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'aloud'}
            onClick={() => setTab('aloud')}
            className={`px-4 py-2 text-sm font-semibold rounded-lg transition-colors whitespace-nowrap ${
              tab === 'aloud'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Đọc & chấm điểm
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'stories'}
            onClick={() => setTab('stories')}
            className={`px-4 py-2 text-sm font-semibold rounded-lg transition-colors whitespace-nowrap ${
              tab === 'stories'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Truyện ngắn
          </button>
        </div>
      </div>

      {/* Level Switcher (A0 / A1 / A2) */}
      <div
        role="group"
        aria-label="Chọn trình độ luyện đọc"
        className="flex flex-wrap items-center gap-2"
      >
        {LEVEL_INFO.map((lv) => {
          const active = selectedLevel === lv.id;
          return (
            <button
              key={lv.id}
              type="button"
              onClick={() => handleChangeLevel(lv.id)}
              className={`px-4 py-2 text-xs sm:text-sm font-bold rounded-xl border-2 transition-colors whitespace-nowrap ${
                active
                  ? 'bg-emerald-50 border-emerald-600 text-emerald-800'
                  : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
              }`}
            >
              {lv.badge} · {lv.name}
            </button>
          );
        })}
      </div>

      {/* Mode 1: Speaking / Reading Aloud + Real Pronunciation Scoring */}
      {tab === 'aloud' ? (
        <section className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-9 space-y-6">
          <div className="flex items-center justify-between gap-4 text-xs text-slate-500">
            <span>
              Câu {safeSentenceIdx + 1}/{levelSentences.length} ·{' '}
              {currentSentence.topic} · Trình độ {currentSentence.level}
            </span>
            {isSentencePracticed && (
              <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                <CheckCircle2 className="w-4 h-4" />
                Đã luyện
              </span>
            )}
          </div>

          {/* Target Sentence with Per-Word Pronunciation Highlighting */}
          <div className="text-center space-y-3 py-3">
            <p className="text-2xl sm:text-3xl font-extrabold leading-snug text-slate-900">
              {scoredResult && scoredResult.words.length > 0
                ? scoredResult.words.map((w, idx) => (
                    <span
                      key={`${w.word}-${idx}`}
                      title={w.noteVi || undefined}
                      className={`inline-block mx-1 ${
                        w.status === 'correct'
                          ? 'text-emerald-600'
                          : w.status === 'close'
                          ? 'text-amber-700 underline decoration-amber-400 underline-offset-4'
                          : 'text-red-600 underline decoration-red-400 decoration-wavy underline-offset-4'
                      }`}
                    >
                      {w.word}
                    </span>
                  ))
                : currentSentence.english}
            </p>
            <p className="text-sm font-mono text-slate-500">
              {currentSentence.ipa}
            </p>
            <p className="text-base font-medium text-sky-700">
              {currentSentence.vietnamese}
            </p>
          </div>

          {/* Primary Listen & Record Controls */}
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() =>
                speakEnglish(currentSentence.english, profile.speechRate)
              }
              className="inline-flex items-center gap-2 px-5 py-3 text-sm font-bold text-white bg-sky-600 hover:bg-sky-700 rounded-xl border-b-4 border-sky-800 active:border-b-0 active:translate-y-0.5 transition-all"
            >
              <Volume2 className="w-4 h-4" />
              {speechState.activeText === currentSentence.english &&
              speechState.status === 'loading'
                ? 'Đang tải...'
                : speechState.activeText === currentSentence.english &&
                  speechState.status === 'playing'
                ? 'Đang phát...'
                : 'Nghe mẫu'}
            </button>
            <button
              type="button"
              onClick={() => speakEnglish(currentSentence.english, 0.65)}
              className="px-4 py-3 text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors"
            >
              Nghe chậm (0.65x)
            </button>
            <button
              type="button"
              disabled={recorder.status === 'scoring'}
              onClick={recorder.startRecording}
              className={`inline-flex items-center gap-2 px-5 py-3 text-sm font-bold rounded-xl border-b-4 active:border-b-0 active:translate-y-0.5 transition-all disabled:opacity-60 ${
                recorder.status === 'recording'
                  ? 'bg-red-600 hover:bg-red-700 border-red-800 text-white'
                  : 'bg-emerald-600 hover:bg-emerald-700 border-emerald-800 text-white'
              }`}
            >
              {recorder.status === 'recording' ? (
                <>
                  <Square className="w-4 h-4 fill-current" />
                  Dừng & chấm ({recorder.secondsLeft}s)
                </>
              ) : recorder.status === 'scoring' ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Đang chấm phát âm...
                </>
              ) : (
                <>
                  <Mic className="w-4 h-4" />
                  Đọc theo & chấm điểm
                </>
              )}
            </button>
          </div>

          {/* Pronunciation Score Result Panel */}
          {scoredResult && grade && (
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <span
                    className={`text-3xl font-extrabold font-mono tabular-nums ${
                      grade.tone === 'good'
                        ? 'text-emerald-700'
                        : grade.tone === 'fair'
                        ? 'text-amber-700'
                        : 'text-red-700'
                    }`}
                  >
                    {scoredResult.score}/100
                  </span>
                  <div>
                    <p
                      className={`text-sm font-bold flex items-center gap-1.5 ${
                        grade.tone === 'good'
                          ? 'text-emerald-800'
                          : grade.tone === 'fair'
                          ? 'text-amber-900'
                          : 'text-red-800'
                      }`}
                    >
                      {grade.tone === 'good' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : (
                        <AlertCircle className="w-4 h-4 shrink-0" />
                      )}
                      <span>{grade.label}</span>
                    </p>
                    {scoredResult.transcript && (
                      <p className="text-xs text-slate-500 mt-0.5">
                        Hệ thống nghe được: “{scoredResult.transcript}”
                      </p>
                    )}
                  </div>
                </div>

                {recorder.recordingUrl && (
                  <button
                    type="button"
                    onClick={recorder.playOwnRecording}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-xl transition-colors whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    Nghe lại giọng bạn
                  </button>
                )}
              </div>

              {/* Score Bar */}
              <div className="h-2 bg-slate-200 rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-transform duration-300 origin-left ${
                    grade.tone === 'good'
                      ? 'bg-emerald-500'
                      : grade.tone === 'fair'
                      ? 'bg-amber-500'
                      : 'bg-red-500'
                  }`}
                  style={{
                    transform: `scaleX(${Math.max(0.03, scoredResult.score / 100)})`,
                  }}
                />
              </div>

              {/* Coaching Feedback */}
              <p className="text-sm text-slate-800 leading-relaxed">
                <strong className="font-bold text-slate-900">Nhận xét: </strong>
                {scoredResult.feedbackVi}
              </p>

              {/* Word-specific improvement notes */}
              {wordTips.length > 0 && (
                <div className="pt-2 border-t border-slate-200 space-y-1">
                  <p className="text-xs font-bold text-slate-500">
                    Từ cần chú ý thêm:
                  </p>
                  <ul className="space-y-1 text-xs text-slate-700">
                    {wordTips.slice(0, 4).map((w, i) => (
                      <li key={`${w.word}-${i}`}>
                        <strong className="font-bold text-slate-900">
                          {w.word}
                        </strong>
                        : {w.noteVi}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {earnedXpBanner && (
            <div
              role="status"
              className="bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl px-4 py-3 text-sm font-semibold flex items-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{earnedXpBanner}</span>
            </div>
          )}

          {recorder.error && (
            <div
              role="alert"
              className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl px-4 py-3 text-sm"
            >
              {recorder.error}
            </div>
          )}

          {/* Pronunciation Tip + Self-Check Fallback */}
          <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4">
            <p className="text-xs text-slate-600 max-w-md">
              <strong className="text-slate-800">Mẹo đọc:</strong>{' '}
              {currentSentence.tipVi}
            </p>
            <button
              type="button"
              onClick={handleManualCompleteSentence}
              className="text-xs font-bold text-emerald-700 hover:text-emerald-800 whitespace-nowrap"
            >
              Tôi đã đọc trôi chảy (+10 XP)
            </button>
          </div>

          {/* Sentence Navigation */}
          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={() =>
                handleChangeSentence(
                  safeSentenceIdx === 0
                    ? levelSentences.length - 1
                    : safeSentenceIdx - 1
                )
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl"
            >
              <ChevronLeft className="w-4 h-4" />
              Câu trước
            </button>
            <button
              type="button"
              onClick={() =>
                handleChangeSentence(
                  (safeSentenceIdx + 1) % levelSentences.length
                )
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl"
            >
              Câu tiếp theo
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      ) : (
        /* Mode 2: Mini Reading Stories */
        <div className="space-y-6">
          {/* Story Picker Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {levelStories.map((story) => {
              const active = story.id === selectedStory.id;
              const done = profile.masteredWordIds.includes(story.id);
              return (
                <button
                  key={story.id}
                  type="button"
                  onClick={() => handleSelectStory(story)}
                  className={`text-left p-4 rounded-2xl border-2 transition-colors flex items-center justify-between gap-3 ${
                    active
                      ? 'bg-emerald-50 border-emerald-500 text-slate-900'
                      : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                  }`}
                >
                  <div>
                    <p className="text-xs text-slate-500">
                      Trình độ {story.level} · +{story.xpReward} XP
                    </p>
                    <p className="text-sm font-bold text-slate-900 mt-0.5">
                      {story.title}
                    </p>
                  </div>
                  {done && (
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                  )}
                </button>
              );
            })}
          </div>

          {/* Active Story Card */}
          <section className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
              <div>
                <h2 className="text-xl font-extrabold text-slate-900">
                  {selectedStory.title}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Nhấn vào từng câu tiếng Anh để nghe đọc mẫu
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowTranslations((s) => !s)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
              >
                {showTranslations ? (
                  <>
                    <EyeOff className="w-3.5 h-3.5" />
                    Ẩn dịch
                  </>
                ) : (
                  <>
                    <Eye className="w-3.5 h-3.5" />
                    Hiện dịch
                  </>
                )}
              </button>
            </div>

            <div className="space-y-3">
              {selectedStory.lines.map((line, i) => (
                <button
                  key={`${selectedStory.id}-${i}`}
                  type="button"
                  onClick={() => speakEnglish(line.en, profile.speechRate)}
                  className="w-full text-left p-4 rounded-xl bg-slate-50 hover:bg-sky-50/70 border border-slate-200 transition-colors flex items-start justify-between gap-3"
                >
                  <div className="space-y-1">
                    <p className="text-xs font-bold text-slate-500">
                      {line.speaker}
                    </p>
                    <p className="text-base font-bold text-slate-900">
                      {line.en}
                    </p>
                    {showTranslations && (
                      <p className="text-sm text-slate-600">{line.vi}</p>
                    )}
                  </div>
                  <Volume2 className="w-4 h-4 text-sky-600 shrink-0 mt-1" />
                </button>
              ))}
            </div>

            {/* 2 Quick Comprehension Checks */}
            <div className="pt-5 border-t border-slate-200 space-y-5">
              <h3 className="text-base font-bold text-slate-900">
                Kiểm tra đọc hiểu nhanh (+{selectedStory.xpReward} XP)
              </h3>

              {selectedStory.questions.map((q, qIdx) => {
                const chosen = storyAnswers[qIdx];
                return (
                  <div key={q.promptVi} className="space-y-2.5">
                    <p className="text-sm font-semibold text-slate-900">
                      {qIdx + 1}. {q.promptVi}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {q.options.map((opt) => {
                        const isChosen = chosen === opt;
                        const isRight = isChosen && opt === q.answer;
                        const isWrong = isChosen && opt !== q.answer;
                        return (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => handleSelectStoryAnswer(qIdx, opt)}
                            className={`text-left px-3.5 py-2.5 text-sm font-medium rounded-xl border-2 transition-colors ${
                              isRight
                                ? 'bg-emerald-50 border-emerald-500 text-emerald-900 font-bold'
                                : isWrong
                                ? 'bg-red-50 border-red-400 text-red-900'
                                : 'bg-white border-slate-200 text-slate-700 hover:border-sky-400'
                            }`}
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {storyCompleted && (
                <div
                  role="status"
                  className="bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl px-4 py-3 text-sm font-bold flex items-center gap-2"
                >
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                  <span>
                    Xuất sắc! Bạn đã hiểu trọn bài đọc và nhận +
                    {selectedStory.xpReward} XP.
                  </span>
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
