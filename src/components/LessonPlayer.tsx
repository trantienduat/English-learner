import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  HelpCircle,
  Loader2,
  Mic,
  Play,
  RotateCcw,
  Square,
  Volume2,
  X,
  XCircle,
} from 'lucide-react';
import {
  getLessonVocab,
  type Lesson,
  type LessonExercise,
  type VocabItem,
} from '../data/curriculum';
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

interface LessonPlayerProps {
  lesson: Lesson;
  onExit: () => void;
  onNextLesson?: (nextLesson: Lesson) => void;
  nextLesson?: Lesson;
}

type LessonStage = 'vocab' | 'quiz' | 'summary';

export function LessonPlayer({
  lesson,
  onExit,
  onNextLesson,
  nextLesson,
}: LessonPlayerProps) {
  const { profile, completeLesson, markWordMastered } = useLearning();

  const vocabList: VocabItem[] = getLessonVocab(lesson);
  const exercises: LessonExercise[] = lesson.exercises;

  const [stage, setStage] = useState<LessonStage>('vocab');
  const [vocabIndex, setVocabIndex] = useState(0);
  const [quizIndex, setQuizIndex] = useState(0);

  const [selectedOption, setSelectedOption] = useState('');
  const [selectedTileIndices, setSelectedTileIndices] = useState<number[]>([]);
  const [showHint, setShowHint] = useState(false);
  const [feedback, setFeedback] = useState<'idle' | 'correct' | 'incorrect'>(
    'idle'
  );
  const [correctCount, setCorrectCount] = useState(0);
  const [hasSavedCompletion, setHasSavedCompletion] = useState(false);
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

  useEffect(() => {
    setStage('vocab');
    setVocabIndex(0);
    setQuizIndex(0);
    setSelectedOption('');
    setSelectedTileIndices([]);
    setShowHint(false);
    setFeedback('idle');
    setCorrectCount(0);
    setHasSavedCompletion(false);
  }, [lesson.id]);

  const currentVocab = vocabList[vocabIndex];
  const currentExercise = exercises[quizIndex];

  const vocabRecorder = usePronunciationRecorder({
    targetText: currentVocab?.term || '',
    maxDurationMs: 7000,
  });
  const { reset: resetVocabRecorder } = vocabRecorder;

  useEffect(() => {
    resetVocabRecorder();
  }, [lesson.id, stage, vocabIndex, resetVocabRecorder]);

  // Prefetch current vocab & example audio so clicking "Nghe" plays instantly
  useEffect(() => {
    if (stage === 'vocab' && currentVocab) {
      prefetchEnglish(currentVocab.term);
      prefetchEnglish(currentVocab.example);
    }
  }, [stage, currentVocab]);

  // Prefetch and auto-play listening exercise audio
  useEffect(() => {
    if (
      stage === 'quiz' &&
      currentExercise?.type === 'listen-choice' &&
      currentExercise.audioText
    ) {
      prefetchEnglish(currentExercise.audioText);
      speakEnglish(currentExercise.audioText, profile.speechRate);
    }
  }, [stage, quizIndex, currentExercise, profile.speechRate]);

  const totalSteps = vocabList.length + exercises.length;
  const currentStepNumber =
    stage === 'vocab'
      ? vocabIndex + 1
      : stage === 'quiz'
      ? vocabList.length + quizIndex + 1
      : totalSteps;
  const progressRatio = Math.min(1, currentStepNumber / Math.max(1, totalSteps));

  const handleNextVocab = () => {
    if (currentVocab) {
      markWordMastered(currentVocab.id, false);
    }
    if (vocabIndex + 1 < vocabList.length) {
      setVocabIndex((i) => i + 1);
    } else {
      setStage('quiz');
      setQuizIndex(0);
    }
  };

  const resetQuestionState = () => {
    setSelectedOption('');
    setSelectedTileIndices([]);
    setShowHint(false);
    setFeedback('idle');
  };

  const builtSentence =
    currentExercise?.type === 'sentence-build' && currentExercise.tiles
      ? selectedTileIndices.map((idx) => currentExercise.tiles![idx]).join(' ')
      : '';

  const canCheckAnswer =
    currentExercise?.type === 'sentence-build'
      ? selectedTileIndices.length > 0
      : Boolean(selectedOption);

  const handleCheckAnswer = () => {
    if (!currentExercise || feedback !== 'idle') return;
    const userAnswer =
      currentExercise.type === 'sentence-build'
        ? builtSentence.trim()
        : selectedOption.trim();

    const isCorrect =
      userAnswer.toLowerCase() === currentExercise.answer.trim().toLowerCase();

    setFeedback(isCorrect ? 'correct' : 'incorrect');
    if (isCorrect) {
      setCorrectCount((c) => c + 1);
    }
  };

  const handleNextExercise = async () => {
    if (quizIndex + 1 < exercises.length) {
      setQuizIndex((i) => i + 1);
      resetQuestionState();
    } else {
      const score = Math.round(
        (correctCount / Math.max(1, exercises.length)) * 100
      );
      setStage('summary');
      if (!hasSavedCompletion) {
        setHasSavedCompletion(true);
        await completeLesson(lesson.id, score, lesson.xpReward);
      }
    }
  };

  const handleToggleTile = (idx: number) => {
    if (feedback !== 'idle') return;
    setSelectedTileIndices((prev) =>
      prev.includes(idx) ? prev.filter((item) => item !== idx) : [...prev, idx]
    );
  };

  const handleRetryLesson = () => {
    setStage('vocab');
    setVocabIndex(0);
    setQuizIndex(0);
    resetQuestionState();
    setCorrectCount(0);
    setHasSavedCompletion(false);
  };

  return (
    <div className="max-w-2xl mx-auto px-5 sm:px-6 py-6 sm:py-8 space-y-6">
      {/* Duolingo-style Minimal Progress Header */}
      <div className="flex items-center gap-4">
        <button
          type="button"
          onClick={onExit}
          aria-label="Thoát bài học"
          className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 rounded-xl transition-colors shrink-0"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex-1 h-3 bg-slate-200 rounded-full overflow-hidden">
          <div
            className="h-full bg-emerald-500 rounded-full transition-transform duration-200 origin-left"
            style={{ transform: `scaleX(${progressRatio})` }}
          />
        </div>

        <span className="text-xs font-mono tabular-nums font-semibold text-slate-500 shrink-0">
          {currentStepNumber}/{totalSteps}
        </span>
      </div>

      {/* Stage 1: Clean Single-Column Vocabulary Card */}
      {stage === 'vocab' && currentVocab && (
        <section className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-9 space-y-7">
          <p className="text-xs font-semibold text-emerald-700">
            Từ mới {vocabIndex + 1}/{vocabList.length} · {lesson.title}
          </p>

          <div className="text-center space-y-2 py-2">
            <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-slate-900">
              {currentVocab.term}
            </h1>
            <p className="text-base font-mono text-slate-500">
              {currentVocab.ipa}
            </p>
            <p className="text-2xl font-bold text-emerald-700 pt-2">
              {currentVocab.meaning}
            </p>

            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-4">
              <button
                type="button"
                onClick={() =>
                  speakEnglish(currentVocab.term, profile.speechRate)
                }
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold text-white bg-sky-600 hover:bg-sky-700 rounded-xl border-b-4 border-sky-800 active:border-b-0 active:translate-y-0.5 transition-all"
              >
                <Volume2 className="w-4 h-4" />
                {speechState.activeText === currentVocab.term &&
                speechState.status === 'loading'
                  ? 'Đang tải...'
                  : speechState.activeText === currentVocab.term &&
                    speechState.status === 'playing'
                  ? 'Đang phát...'
                  : 'Nghe chuẩn'}
              </button>
              <button
                type="button"
                onClick={() => speakEnglish(currentVocab.term, 0.65)}
                className="px-4 py-2.5 text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors"
              >
                Nghe chậm
              </button>
              <button
                type="button"
                disabled={vocabRecorder.status === 'scoring'}
                onClick={vocabRecorder.startRecording}
                className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-bold rounded-xl border-b-4 active:border-b-0 active:translate-y-0.5 transition-all disabled:opacity-60 ${
                  vocabRecorder.status === 'recording'
                    ? 'bg-red-600 hover:bg-red-700 border-red-800 text-white'
                    : 'bg-emerald-600 hover:bg-emerald-700 border-emerald-800 text-white'
                }`}
              >
                {vocabRecorder.status === 'recording' ? (
                  <>
                    <Square className="w-4 h-4 fill-current" />
                    Dừng ({vocabRecorder.secondsLeft}s)
                  </>
                ) : vocabRecorder.status === 'scoring' ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Đang chấm...
                  </>
                ) : (
                  <>
                    <Mic className="w-4 h-4" />
                    Đọc lại & chấm
                  </>
                )}
              </button>
            </div>

            {vocabRecorder.error && (
              <p
                role="alert"
                className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2 mt-3"
              >
                {vocabRecorder.error}
              </p>
            )}

            {vocabRecorder.result && (() => {
              const res = vocabRecorder.result!;
              const g = getPronunciationGrade(res.score);
              return (
                <div className="mt-4 text-left bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`text-xl font-extrabold font-mono tabular-nums ${
                          g.tone === 'good'
                            ? 'text-emerald-700'
                            : g.tone === 'fair'
                            ? 'text-amber-700'
                            : 'text-red-700'
                        }`}
                      >
                        {res.score}/100
                      </span>
                      <span
                        className={`text-xs font-bold inline-flex items-center gap-1 ${
                          g.tone === 'good'
                            ? 'text-emerald-800'
                            : g.tone === 'fair'
                            ? 'text-amber-900'
                            : 'text-red-800'
                        }`}
                      >
                        {g.tone === 'good' ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        ) : (
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        )}
                        {g.label}
                      </span>
                    </div>
                    {vocabRecorder.recordingUrl && (
                      <button
                        type="button"
                        onClick={vocabRecorder.playOwnRecording}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        Nghe lại
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-slate-700 leading-relaxed">
                    {res.feedbackVi}
                  </p>
                </div>
              );
            })()}
          </div>

          <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-base font-bold text-slate-900">
                {currentVocab.example}
              </p>
              <button
                type="button"
                onClick={() =>
                  speakEnglish(currentVocab.example, profile.speechRate)
                }
                aria-label="Nghe câu ví dụ"
                className="p-1.5 text-sky-700 hover:bg-sky-100 rounded-lg shrink-0"
              >
                <Volume2 className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-slate-600">{currentVocab.exampleVi}</p>
            <p className="text-xs text-slate-500 pt-1">
              Mẹo đọc: {currentVocab.pronunciationTip}
            </p>
          </div>

          <div className="flex items-center justify-between gap-3 pt-2">
            <button
              type="button"
              disabled={vocabIndex === 0}
              onClick={() => setVocabIndex((i) => Math.max(0, i - 1))}
              className="px-4 py-2.5 text-sm font-semibold text-slate-600 hover:text-slate-900 disabled:opacity-40"
            >
              Trước
            </button>
            <button
              type="button"
              onClick={handleNextVocab}
              className="inline-flex items-center gap-2 px-6 py-3 text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl border-b-4 border-emerald-800 active:border-b-0 active:translate-y-0.5 transition-all"
            >
              <span>
                {vocabIndex + 1 < vocabList.length
                  ? 'Tiếp tục'
                  : 'Làm bài tập ngay'}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      )}

      {/* Stage 2: Distraction-Free Duolingo Quiz */}
      {stage === 'quiz' && currentExercise && (
        <section className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-9 space-y-6">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs font-semibold text-slate-500">
              Bài tập {quizIndex + 1}/{exercises.length}
            </p>
            <button
              type="button"
              onClick={() => setShowHint((prev) => !prev)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-sky-700"
            >
              <HelpCircle className="w-4 h-4" />
              {showHint ? 'Ẩn gợi ý' : 'Gợi ý'}
            </button>
          </div>

          <h1 className="text-2xl font-extrabold text-slate-900">
            {currentExercise.promptVi}
          </h1>

          {showHint && (
            <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl px-4 py-2.5 text-sm">
              {currentExercise.hintVi}
            </div>
          )}

          {currentExercise.type === 'listen-choice' &&
            currentExercise.audioText && (
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() =>
                    speakEnglish(currentExercise.audioText!, profile.speechRate)
                  }
                  className="inline-flex items-center gap-2 px-6 py-3.5 text-base font-bold text-white bg-sky-600 hover:bg-sky-700 rounded-xl border-b-4 border-sky-800 active:border-b-0 active:translate-y-0.5 transition-all"
                >
                  <Volume2 className="w-5 h-5" />
                  {speechState.activeText === currentExercise.audioText &&
                  speechState.status === 'loading'
                    ? 'Đang tải...'
                    : speechState.activeText === currentExercise.audioText &&
                      speechState.status === 'playing'
                    ? 'Đang phát...'
                    : 'Nghe'}
                </button>
                <button
                  type="button"
                  onClick={() => speakEnglish(currentExercise.audioText!, 0.65)}
                  className="px-4 py-3.5 text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl"
                >
                  Chậm
                </button>
              </div>
            )}

          {currentExercise.type === 'fill-blank' &&
            currentExercise.sentenceWithBlank && (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 text-xl font-bold text-slate-900 text-center">
                {currentExercise.sentenceWithBlank.replace(
                  '_____',
                  selectedOption ? `[ ${selectedOption} ]` : '_____'
                )}
              </div>
            )}

          {currentExercise.options && (
            <div className="grid grid-cols-1 gap-3">
              {currentExercise.options.map((opt) => {
                const isSelected = selectedOption === opt;
                const isCorrectOpt =
                  feedback !== 'idle' && opt === currentExercise.answer;
                const isWrongSelected =
                  feedback === 'incorrect' && isSelected && !isCorrectOpt;

                let style =
                  'bg-white border-slate-200 border-b-4 text-slate-800 hover:bg-slate-50';
                if (isCorrectOpt) {
                  style =
                    'bg-emerald-50 border-emerald-500 border-b-4 text-emerald-900 font-bold';
                } else if (isWrongSelected) {
                  style =
                    'bg-red-50 border-red-400 border-b-4 text-red-900 font-bold';
                } else if (isSelected) {
                  style =
                    'bg-sky-50 border-sky-500 border-b-4 text-sky-900 font-bold';
                }

                return (
                  <button
                    key={opt}
                    type="button"
                    disabled={feedback !== 'idle'}
                    onClick={() => setSelectedOption(opt)}
                    className={`text-left px-5 py-3.5 rounded-xl border-2 text-base transition-colors disabled:cursor-default ${style}`}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>
          )}

          {currentExercise.type === 'sentence-build' &&
            currentExercise.tiles && (
              <div className="space-y-5">
                <div className="min-h-[68px] p-4 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 flex flex-wrap items-center gap-2">
                  {selectedTileIndices.length === 0 ? (
                    <span className="text-sm text-slate-400">
                      Chọn từng từ bên dưới để ghép thành câu...
                    </span>
                  ) : (
                    selectedTileIndices.map((tileIdx) => (
                      <button
                        key={`chosen-${tileIdx}`}
                        type="button"
                        disabled={feedback !== 'idle'}
                        onClick={() => handleToggleTile(tileIdx)}
                        className="px-3.5 py-2 text-base font-bold bg-white border-2 border-sky-400 text-slate-900 rounded-xl"
                      >
                        {currentExercise.tiles![tileIdx]}
                      </button>
                    ))
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  {currentExercise.tiles.map((tile, idx) => {
                    const isUsed = selectedTileIndices.includes(idx);
                    return (
                      <button
                        key={`bank-${idx}`}
                        type="button"
                        disabled={isUsed || feedback !== 'idle'}
                        onClick={() => handleToggleTile(idx)}
                        className={`px-4 py-2.5 text-base font-semibold rounded-xl border-2 border-b-4 transition-colors ${
                          isUsed
                            ? 'bg-slate-100 border-slate-200 text-slate-300'
                            : 'bg-white border-slate-300 text-slate-900 hover:border-sky-500'
                        }`}
                      >
                        {tile}
                      </button>
                    );
                  })}

                  {selectedTileIndices.length > 0 && feedback === 'idle' && (
                    <button
                      type="button"
                      onClick={() => setSelectedTileIndices([])}
                      className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-slate-500 hover:text-slate-900 ml-auto"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Xếp lại
                    </button>
                  )}
                </div>
              </div>
            )}

          {feedback !== 'idle' && (
            <div
              role="status"
              className={`rounded-xl p-4 border flex items-start gap-3 ${
                feedback === 'correct'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-red-50 border-red-200 text-red-900'
              }`}
            >
              {feedback === 'correct' ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <XCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
              )}
              <div className="text-sm space-y-0.5">
                <p className="font-bold">
                  {feedback === 'correct'
                    ? 'Chuẩn xác!'
                    : `Đáp án đúng: ${currentExercise.answer}`}
                </p>
                <p>{currentExercise.explanationVi}</p>
              </div>
            </div>
          )}

          <div className="pt-2">
            {feedback === 'idle' ? (
              <button
                type="button"
                disabled={!canCheckAnswer}
                onClick={handleCheckAnswer}
                className="w-full py-3.5 text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400 disabled:border-slate-200 rounded-xl border-b-4 border-emerald-800 active:border-b-0 active:translate-y-0.5 transition-all"
              >
                Kiểm tra
              </button>
            ) : (
              <button
                type="button"
                onClick={handleNextExercise}
                className="w-full py-3.5 text-sm font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-xl border-b-4 border-slate-950 active:border-b-0 active:translate-y-0.5 transition-all"
              >
                {quizIndex + 1 < exercises.length
                  ? 'Tiếp tục'
                  : 'Hoàn thành bài học'}
              </button>
            )}
          </div>
        </section>
      )}

      {/* Stage 3: Crisp Completion Card */}
      {stage === 'summary' && (
        <section className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-6">
          <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-9 h-9" />
          </div>

          <div>
            <p className="text-sm font-bold text-emerald-700">
              Hoàn thành {lesson.orderLabel}
            </p>
            <h1 className="text-3xl font-extrabold text-slate-900 mt-1">
              +{lesson.xpReward} XP
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Độ chính xác:{' '}
              <strong className="font-mono tabular-nums text-slate-900">
                {Math.round(
                  (correctCount / Math.max(1, exercises.length)) * 100
                )}
                %
              </strong>{' '}
              — Điểm đã được cộng vào nhóm bạn của bạn!
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={handleRetryLesson}
              className="px-5 py-3 text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl"
            >
              Làm lại
            </button>
            {nextLesson && onNextLesson ? (
              <button
                type="button"
                onClick={() => onNextLesson(nextLesson)}
                className="px-6 py-3 text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl border-b-4 border-emerald-800"
              >
                Học {nextLesson.orderLabel}
              </button>
            ) : (
              <button
                type="button"
                onClick={onExit}
                className="px-6 py-3 text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl border-b-4 border-emerald-800"
              >
                Về trang chính
              </button>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
