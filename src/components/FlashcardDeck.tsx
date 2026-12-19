import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  RotateCw,
  Volume2,
} from 'lucide-react';
import {
  CATEGORY_LABELS,
  VOCABULARY,
  type TopicCategory,
  type VocabItem,
} from '../data/curriculum';
import { useLearning } from '../context/LearningContext';
import { speakEnglish } from '../lib/speech';

type FilterTopic = 'all' | Exclude<TopicCategory, 'custom'>;

const FILTER_OPTIONS: { id: FilterTopic; label: string }[] = [
  { id: 'all', label: 'Tất cả' },
  { id: 'greetings', label: CATEGORY_LABELS.greetings },
  { id: 'numbers', label: CATEGORY_LABELS.numbers },
  { id: 'family', label: CATEGORY_LABELS.family },
  { id: 'food', label: CATEGORY_LABELS.food },
  { id: 'travel', label: CATEGORY_LABELS.travel },
  { id: 'daily', label: CATEGORY_LABELS.daily },
];

export function FlashcardDeck() {
  const {
    profile,
    markWordMastered,
    toggleBookmarkVocab,
    isVocabBookmarked,
  } = useLearning();

  const [topic, setTopic] = useState<FilterTopic>('all');
  const [deck, setDeck] = useState<VocabItem[]>(VOCABULARY);
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [sessionReviewed, setSessionReviewed] = useState(0);

  const filteredBase = useMemo(() => {
    if (topic === 'all') return VOCABULARY;
    return VOCABULARY.filter((v) => v.category === topic);
  }, [topic]);

  useEffect(() => {
    setDeck(filteredBase);
    setIndex(0);
    setFlipped(false);
  }, [filteredBase]);

  const currentCard = deck[index];

  const handleNext = useCallback(() => {
    setFlipped(false);
    setIndex((prev) => (prev + 1 < deck.length ? prev + 1 : 0));
  }, [deck.length]);

  const handlePrev = useCallback(() => {
    setFlipped(false);
    setIndex((prev) => (prev - 1 >= 0 ? prev - 1 : Math.max(0, deck.length - 1)));
  }, [deck.length]);

  const handleNeedsReview = () => {
    if (!currentCard) return;
    setSessionReviewed((c) => c + 1);
    setFlipped(false);
    // Re-queue current card a few positions ahead for spaced repetition
    if (deck.length > 2) {
      setDeck((prev) => {
        const copy = [...prev];
        const [item] = copy.splice(index, 1);
        const insertAt = Math.min(copy.length, index + 3);
        copy.splice(insertAt, 0, item);
        return copy;
      });
    } else {
      handleNext();
    }
  };

  const handleMarkMastered = async () => {
    if (!currentCard) return;
    setSessionReviewed((c) => c + 1);
    await markWordMastered(currentCard.id, true);
    handleNext();
  };

  // Keyboard shortcuts: Space to flip, R to replay audio, Left/Right arrows
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        setFlipped((f) => !f);
      } else if (e.key === 'ArrowRight') {
        handleNext();
      } else if (e.key === 'ArrowLeft') {
        handlePrev();
      } else if (e.key.toLowerCase() === 'r' && currentCard) {
        speakEnglish(currentCard.term, profile.speechRate);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleNext, handlePrev, currentCard, profile.speechRate]);

  if (!currentCard) return null;

  const isMastered = profile.masteredWordIds.includes(currentCard.id);
  const isBookmarked = isVocabBookmarked(currentCard.id);

  return (
    <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-8 sm:py-10 space-y-8">
      {/* Header + Topic Filter Bar */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-extrabold tracking-tight text-slate-900">
              Thẻ ghi nhớ từ vựng
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Lật thẻ để tự kiểm tra nghĩa tiếng Việt, nghe phát âm và đánh dấu
              các từ đã thuộc.
            </p>
          </div>
          <p className="text-sm text-slate-600 font-mono tabular-nums">
            Thẻ {index + 1}/{deck.length} · Đã ôn phiên này: {sessionReviewed}
          </p>
        </div>

        {/* Interactive Topic Filter Buttons */}
        <div
          role="group"
          aria-label="Lọc bộ thẻ theo chủ đề"
          className="flex flex-wrap items-center gap-1.5 p-1.5 bg-slate-100 rounded-xl w-fit"
        >
          {FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setTopic(opt.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                topic === opt.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Two-Zone Layout: 3D Flip Stage (left) + Pronunciation & Controls (right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <section className="lg:col-span-8 space-y-5">
          {/* 3D Interactive Flashcard */}
          <div className="perspective-1000">
            <div
              role="button"
              tabIndex={0}
              aria-label={
                flipped
                  ? 'Mặt sau thẻ ghi nhớ, nhấn để quay lại mặt trước'
                  : 'Mặt trước thẻ ghi nhớ, nhấn để lật xem nghĩa tiếng Việt'
              }
              onClick={() => setFlipped((f) => !f)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  setFlipped((f) => !f);
                }
              }}
              className={`relative w-full min-h-[340px] sm:min-h-[380px] cursor-pointer preserve-3d transition-transform duration-300 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 rounded-2xl ${
                flipped ? 'rotate-y-180' : ''
              }`}
            >
              {/* Card Front (English + IPA) */}
              <div className="absolute inset-0 backface-hidden bg-white border border-slate-200 rounded-2xl p-8 sm:p-10 flex flex-col justify-between">
                <div className="flex items-center justify-between gap-4 text-xs text-slate-500">
                  <span>
                    {CATEGORY_LABELS[currentCard.category]} · Mặt trước (Tiếng Anh)
                  </span>
                  {isMastered && (
                    <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                      <CheckCircle2 className="w-4 h-4" />
                      Đã thuộc
                    </span>
                  )}
                </div>

                <div className="text-center space-y-3 my-auto">
                  <p className="text-4xl sm:text-5xl font-extrabold tracking-tight text-slate-900">
                    {currentCard.term}
                  </p>
                  <p className="text-lg font-mono text-slate-500">
                    {currentCard.ipa}
                  </p>
                  <div className="pt-3 flex items-center justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        speakEnglish(currentCard.term, profile.speechRate);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors"
                    >
                      <Volume2 className="w-4 h-4" />
                      Nghe phát âm
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        speakEnglish(currentCard.term, 0.65);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
                    >
                      Chậm (0.65x)
                    </button>
                  </div>
                </div>

                <p className="text-center text-xs text-slate-400">
                  Nhấn vào thẻ hoặc phím Space để xem nghĩa tiếng Việt
                </p>
              </div>

              {/* Card Back (Vietnamese Meaning + Example) */}
              <div className="absolute inset-0 backface-hidden rotate-y-180 bg-white border border-sky-300 rounded-2xl p-8 sm:p-10 flex flex-col justify-between">
                <div className="flex items-center justify-between gap-4 text-xs text-slate-500">
                  <span>Mặt sau (Nghĩa & Ví dụ)</span>
                  <span className="font-mono">{currentCard.ipa}</span>
                </div>

                <div className="text-center space-y-4 my-auto">
                  <p className="text-sm font-medium text-slate-500">
                    {currentCard.term}
                  </p>
                  <p className="text-3xl sm:text-4xl font-extrabold text-sky-700">
                    {currentCard.meaning}
                  </p>

                  <div className="max-w-lg mx-auto pt-4 border-t border-slate-100 space-y-1.5">
                    <p className="text-base font-semibold text-slate-900">
                      “{currentCard.example}”
                    </p>
                    <p className="text-sm text-slate-600">
                      {currentCard.exampleVi}
                    </p>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        speakEnglish(currentCard.example, profile.speechRate);
                      }}
                      className="inline-flex items-center gap-1.5 mt-2 px-3 py-1.5 text-xs font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 rounded-lg transition-colors"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      Nghe cả câu ví dụ
                    </button>
                  </div>
                </div>

                <p className="text-center text-xs text-slate-400">
                  Đánh giá mức độ ghi nhớ của bạn bên dưới
                </p>
              </div>
            </div>
          </div>

          {/* Primary Assessment & Navigation Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handlePrev}
                aria-label="Thẻ trước"
                className="p-2.5 text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl transition-colors"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() => setFlipped((f) => !f)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl transition-colors whitespace-nowrap"
              >
                <RotateCw className="w-4 h-4" />
                Lật thẻ
              </button>
              <button
                type="button"
                onClick={handleNext}
                aria-label="Thẻ tiếp theo"
                className="p-2.5 text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl transition-colors"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleNeedsReview}
                className="px-4 py-2.5 text-sm font-semibold text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-xl transition-colors whitespace-nowrap"
              >
                Chưa nhớ · Hỏi lại sau
              </button>
              <button
                type="button"
                onClick={handleMarkMastered}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition-colors whitespace-nowrap"
              >
                <CheckCircle2 className="w-4 h-4" />
                {isMastered ? 'Đã thuộc · Thẻ kế' : 'Đã thuộc (+5 XP)'}
              </button>
            </div>
          </div>
        </section>

        {/* Right Companion Panel: Pronunciation Tip + Bookmark + Shortcuts */}
        <aside className="lg:col-span-4 space-y-6">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-bold text-slate-900">
                Ghi chú phát âm
              </h2>
              <button
                type="button"
                onClick={() => toggleBookmarkVocab(currentCard)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  isBookmarked
                    ? 'bg-sky-50 text-sky-700'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {isBookmarked ? (
                  <>
                    <BookmarkCheck className="w-4 h-4" />
                    Đã lưu
                  </>
                ) : (
                  <>
                    <Bookmark className="w-4 h-4" />
                    Lưu sổ tay
                  </>
                )}
              </button>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed">
              {currentCard.pronunciationTip}
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
            <h2 className="text-base font-bold text-slate-900">
              Tiến độ thuộc từ
            </h2>
            <p className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
              {profile.masteredWordIds.length}{' '}
              <span className="text-sm font-normal font-sans text-slate-500">
                / {VOCABULARY.length} từ căn bản
              </span>
            </p>
            <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-emerald-600 rounded-full transition-transform duration-300 origin-left"
                style={{
                  transform: `scaleX(${Math.max(
                    0.02,
                    profile.masteredWordIds.length / VOCABULARY.length
                  )})`,
                }}
              />
            </div>

            <div className="pt-4 mt-2 border-t border-slate-100 space-y-1.5 text-xs text-slate-500">
              <p className="font-semibold text-slate-700">Phím tắt tiện lợi</p>
              <p>Space: Lật thẻ · R: Nghe phát âm · ← / →: Đổi thẻ</p>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
